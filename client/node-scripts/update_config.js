#!/usr/bin/env node
/**
 * Update governance parameters of a deployed upgrade-manager contract by
 * calling its admin-only `update_config` entry point, signed with the ADMIN
 * key.
 *
 * Usage:
 *   node update_config.js <CONTRACT_ID> <VOTING_PERIOD> <TIMELOCK_DELAY> \
 *        <QUORUM> <APPROVAL_THRESHOLD_PCT> [options]
 *
 * Options:
 *   --network <name>      testnet (default) | mainnet | futurenet | standalone
 *   --rpc-url <url>       override the RPC URL for the chosen network
 *   --passphrase <text>   override the network passphrase
 *   --yes                 skip the confirmation prompt (for CI)
 *
 * Credentials:
 *   SOROBAN_ADMIN_SECRET (or ADMIN_SECRET_KEY) — the admin secret key
 *   (starts with "S"). The derived public key is passed to the contract as the
 *   `caller` argument and signs the transaction, so `require_admin` passes.
 *
 * Behaviour:
 *   1. Validates every parameter locally with the same bounds the contract
 *      enforces in `validate_config` (voting_period >= 1, timelock_delay >= 1,
 *      quorum >= 1, 1 <= approval_threshold_pct <= 100), so obvious mistakes
 *      fail before any network round-trip.
 *   2. Prints a summary and asks for confirmation before touching the network.
 *   3. Simulates the invocation and decodes contract errors
 *      (Unauthorized, InvalidThreshold, ...) before submitting.
 *   4. Signs with the admin key, submits, and waits for completion.
 */

'use strict';

const readline = require('node:readline/promises');

const sdk = require('@stellar/stellar-sdk');

// ---------------------------------------------------------------------------
// Error decoder — maps contract Error codes (contracts/upgrade-manager/src/types.rs)
// to their names, the same way docs/error-troubleshooting.md documents them.
// ---------------------------------------------------------------------------

const CONTRACT_ERRORS = {
  1: 'AlreadyInitialized',
  2: 'Unauthorized',
  3: 'ProposalNotFound',
  4: 'VotingClosed',
  5: 'AlreadyVoted',
  6: 'NotQueued',
  7: 'TimelockNotExpired',
  8: 'ProposalDefeated',
  9: 'DescriptionTooLong',
  10: 'InvalidThreshold',
  11: 'InvalidTimelockDelay',
  12: 'InvalidQuorum',
  13: 'ProposalFinalized',
  14: 'NotInitialized',
  15: 'Overflow',
  16: 'VotingPeriodEnded',
  17: 'VotingStillActive',
  18: 'EmptyDescription',
  19: 'InvalidVotingPeriod',
  20: 'EmptyTitle',
  21: 'TitleTooLong',
  22: 'HasDelegated',
  23: 'CannotDelegateToSelf',
  24: 'NotDelegating',
};

/** Find the first contract-error marker (e.g. "Error(Contract, #12)") in a stringified value. */
function decodeContractError(text) {
  const value = String(text);
  const contractMatch = /Contract,\s*#(\d+)/.exec(value);
  const match = contractMatch || /#(\d+)/.exec(value);
  if (!match) {
    return null;
  }
  const code = Number(match[1]);
  const name = CONTRACT_ERRORS[code];
  if (name) {
    return `${name} (contract error code ${code})`;
  }
  return `unknown contract error code ${code}`;
}

// ---------------------------------------------------------------------------
// Argument parsing and local validation
// ---------------------------------------------------------------------------

function usage(exitCode) {
  process.stderr.write(
    [
      'Usage: node update_config.js <CONTRACT_ID> <VOTING_PERIOD> <TIMELOCK_DELAY> <QUORUM> <APPROVAL_THRESHOLD_PCT>',
      '  [--network testnet|mainnet|futurenet|standalone] [--rpc-url URL] [--passphrase TEXT] [--yes]',
      '',
      'The admin secret key must be provided in SOROBAN_ADMIN_SECRET (or ADMIN_SECRET_KEY).',
      'It is never accepted as a command-line argument, so it stays out of shell history.',
    ].join('\n')
  );
  process.exit(exitCode);
}

function parseArgs(argv) {
  const positional = [];
  const options = { network: 'testnet', rpcUrl: null, passphrase: null, yes: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--network') options.network = argv[++i];
    else if (arg === '--rpc-url') options.rpcUrl = argv[++i];
    else if (arg === '--passphrase') options.passphrase = argv[++i];
    else if (arg === '--yes') options.yes = true;
    else if (arg === '--help' || arg === '-h') usage(0);
    else positional.push(arg);
  }
  return { positional, options };
}

const INVALID_ERROR_NAMES = {
  voting_period: 'InvalidVotingPeriod',
  timelock_delay: 'InvalidTimelockDelay',
  quorum: 'InvalidQuorum',
  approval_threshold_pct: 'InvalidThreshold',
};

/** Validate one parameter with the contract's own bounds; returns an error string or null. */
function validateParam(name, raw, min, max) {
  const value = Number(raw);
  if (!Number.isInteger(value) || String(raw).trim() === '') {
    return `${name}: "${raw}" is not an integer`;
  }
  if (value < min) {
    return `${name}: ${value} is below the minimum of ${min} (${INVALID_ERROR_NAMES[name]})`;
  }
  if (max !== null && value > max) {
    return `${name}: ${value} is above the maximum of ${max} (${INVALID_ERROR_NAMES[name]})`;
  }
  return null;
}

function validateLocally(params) {
  return [
    validateParam('voting_period', params.voting_period, 1, null),
    validateParam('timelock_delay', params.timelock_delay, 1, null),
    validateParam('quorum', params.quorum, 1, null),
    validateParam('approval_threshold_pct', params.approval_threshold_pct, 1, 100),
  ].filter(Boolean);
}

const NETWORKS = {
  testnet: {
    rpcUrl: 'https://soroban-testnet.stellar.org',
    passphrase: sdk.Networks.TESTNET,
  },
  futurenet: {
    rpcUrl: 'https://rpc-futurenet.stellar.org',
    passphrase: sdk.Networks.FUTURENET,
  },
  mainnet: {
    rpcUrl: 'https://soroban-mainnet.stellar.org:443',
    passphrase: sdk.Networks.PUBLIC,
  },
  standalone: {
    rpcUrl: 'http://127.0.0.1:8000',
    passphrase: sdk.Networks.STANDALONE,
  },
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function confirm(message) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`${message} `)).trim().toLowerCase();
  rl.close();
  return answer === 'y' || answer === 'yes';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForTransaction(server, hash) {
  const deadline = Date.now() + 90_000;
  for (;;) {
    const response = await server.getTransaction(hash);
    if (response.status === 'SUCCESSFUL') return response;
    if (response.status === 'FAILED') {
      throw new Error(`transaction ${hash} failed: ${JSON.stringify(response)}`);
    }
    // NOT_FOUND and PENDING both mean "keep polling".
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for transaction ${hash}`);
    }
    await sleep(3_000);
  }
}

async function main() {
  const { positional, options } = parseArgs(process.argv.slice(2));
  if (positional.length !== 5) {
    process.stderr.write(`expected 5 positional arguments, got ${positional.length}\n\n`);
    usage(1);
  }
  const [contractId, votingPeriod, timelockDelay, quorum, threshold] = positional;

  const network = NETWORKS[options.network];
  if (!network && !options.rpcUrl) {
    process.stderr.write(`unknown network "${options.network}"\n\n`);
    usage(1);
  }

  const params = {
    voting_period: votingPeriod,
    timelock_delay: timelockDelay,
    quorum: quorum,
    approval_threshold_pct: threshold,
  };

  // 1. Local validation with the contract's own bounds — fail fast, submit nothing.
  const failures = validateLocally(params);
  if (failures.length > 0) {
    process.stderr.write(`local validation failed — nothing was submitted:\n  ${failures.join('\n  ')}\n`);
    process.exit(1);
  }

  const secretKey = process.env.SOROBAN_ADMIN_SECRET || process.env.ADMIN_SECRET_KEY;
  if (!secretKey) {
    process.stderr.write('set SOROBAN_ADMIN_SECRET (or ADMIN_SECRET_KEY) to the admin secret key\n');
    process.exit(1);
  }
  let adminKeypair;
  try {
    adminKeypair = sdk.Keypair.fromSecret(secretKey.trim());
  } catch (err) {
    process.stderr.write(`admin secret key is invalid: ${err.message}\n`);
    process.exit(1);
  }
  const adminAddress = adminKeypair.publicKey();

  const rpcUrl = options.rpcUrl || (network ? network.rpcUrl : null);
  const passphrase = options.passphrase || (network ? network.passphrase : null);
  if (!rpcUrl || !passphrase) {
    process.stderr.write('a custom --rpc-url requires a custom --passphrase too\n');
    process.exit(1);
  }

  // 2. Summarize and confirm before any network round-trip.
  const summary =
    `update_config on ${contractId}\n` +
    `  admin (signer):        ${adminAddress}\n` +
    `  voting_period:         ${params.voting_period} ledgers\n` +
    `  timelock_delay:        ${params.timelock_delay} ledgers\n` +
    `  quorum:                ${params.quorum} votes\n` +
    `  approval_threshold:    ${params.approval_threshold_pct} %\n` +
    `  network:               ${options.network} (${rpcUrl})`;
  process.stdout.write(`${summary}\n`);

  if (!options.yes) {
    const ok = await confirm('Submit this configuration change? (yes/no)');
    if (!ok) {
      process.stdout.write('aborted — nothing was submitted\n');
      process.exit(0);
    }
  }

  // 3. Build, simulate, submit.
  const server = new sdk.rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith('http://') });

  let adminAccount;
  try {
    adminAccount = await server.getAccount(adminAddress);
  } catch (err) {
    process.stderr.write(
      `could not load the admin account ${adminAddress} from ${rpcUrl} — ` +
        `check that the secret key belongs to a funded account on ${options.network}: ${err.message || err}\n`
    );
    process.exit(1);
  }

  const contract = new sdk.Contract(contractId);
  const callerScVal = new sdk.Address(adminAddress).toScVal();
  const transaction = new sdk.TransactionBuilder(adminAccount, {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      contract.call(
        'update_config',
        callerScVal,
        sdk.nativeToScVal(Number(params.voting_period), { type: 'u32' }),
        sdk.nativeToScVal(Number(params.timelock_delay), { type: 'u32' }),
        sdk.nativeToScVal(Number(params.quorum), { type: 'u32' }),
        sdk.nativeToScVal(Number(params.approval_threshold_pct), { type: 'u32' })
      )
    )
    .setTimeout(60)
    .build();

  // Simulate first so contract-level rejections (Unauthorized, Invalid*, ...)
  // surface before anything is signed or broadcast.
  const simulation = await server.simulateTransaction(transaction);
  if (sdk.rpc.Api.isSimulationError(simulation)) {
    const decoded = decodeContractError(simulation.error || JSON.stringify(simulation));
    process.stderr.write(`simulation rejected the call: ${decoded || JSON.stringify(simulation)}\n`);
    process.exit(1);
  }

  transaction.sign(adminKeypair);
  const sendResponse = await server.sendTransaction(transaction);
  if (sendResponse.status === 'ERROR') {
    const detail = sendResponse.errorResult
      ? sendResponse.errorResult.toString()
      : JSON.stringify(sendResponse);
    const decoded = decodeContractError(detail);
    throw new Error(decoded ? `submission failed: ${decoded}` : `submission failed: ${detail}`);
  }

  process.stdout.write(`submitted transaction ${sendResponse.hash}\n`);
  await waitForTransaction(server, sendResponse.hash);
  process.stdout.write('update_config succeeded — verify with get_config on the same contract\n');
}

main().catch((err) => {
  const decoded = decodeContractError((err && err.message) || String(err));
  process.stderr.write(`error: ${decoded || (err && err.message) || err}\n`);
  process.exit(1);
});
