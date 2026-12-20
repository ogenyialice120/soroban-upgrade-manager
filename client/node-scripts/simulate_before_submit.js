#!/usr/bin/env node
'use strict';

/**
 * Simulate a propose_upgrade transaction before submitting it.
 *
 * This script demonstrates the simulate-then-submit pattern:
 *
 *   1. Build a `propose_upgrade` transaction for the upgrade manager.
 *   2. Call the RPC endpoint's simulateTransaction to run the invocation
 *      without committing anything.
 *   3. If simulation reports an error, print a decoded, human-readable
 *      contract error and exit WITHOUT submitting.
 *   4. If simulation succeeds, print the simulation result (the new proposal
 *      ID, CPU instructions and minimum fee), then submit the real transaction
 *      and print its transaction result.
 *
 * Configuration (environment variables):
 *   RPC_URL            - Soroban RPC endpoint (default: public testnet RPC).
 *   NETWORK_PASSPHRASE - default: Stellar testnet passphrase.
 *   CONTRACT_ID        - upgrade manager contract ID (strkey `C...`).
 *                        Default: the testnet deployment recorded in README.md.
 *   TARGET_CONTRACT_ID - contract being upgraded (strkey `C...`). Default: the
 *                        example-target testnet deployment from README.md.
 *   NEW_WASM_HASH      - hex SHA-256 of the already-uploaded WASM bytecode.
 *   TITLE / DESCRIPTION- proposal title (<=128 bytes) and description
 *                        (<=256 bytes).
 *   PROPOSER           - strkey `G...` address of the proposer.
 *   SECRET_KEY         - strkey `S...` seed of the proposer. Required to
 *                        submit; if unset the script stops after simulating.
 *   SUBMIT             - set to `1` to submit after a successful simulation.
 *                        Both a funded SECRET_KEY and SUBMIT=1 are required
 *                        before anything is broadcast.
 *
 * Usage (inside client/, after `npm install`):
 *   node node-scripts/simulate_before_submit.js                # simulate only
 *   SUBMIT=1 SECRET_KEY=S... node node-scripts/simulate_before_submit.js
 */

const sdk = require('@stellar/stellar-sdk');
const { xdr } = sdk;

const RPC_URL = process.env.RPC_URL || 'https://soroban-testnet.stellar.org';
const NETWORK_PASSPHRASE =
  process.env.NETWORK_PASSPHRASE || sdk.Networks.TESTNET;
const CONTRACT_ID =
  process.env.CONTRACT_ID ||
  'CCSOYARHTTTE6I5WT27EHGQEHZZMNI6KNT6SCTWDYIK6TDJ3HA3RLYDW';
const TARGET_CONTRACT_ID =
  process.env.TARGET_CONTRACT_ID ||
  'CBIV5DVEAKHGS3KQMBJB6J4KPQIVOHKNFE2IDS7UADHWNBST466MKBWQ';
const NEW_WASM_HASH =
  process.env.NEW_WASM_HASH ||
  '847f384de0399e007643b51c7b4b421e29a9e5f28f8b53f320593fbbee2d1f3c';
const TITLE = process.env.TITLE || 'Simulate-before-submit example';
const DESCRIPTION =
  process.env.DESCRIPTION ||
  'Example proposal created by client/node-scripts/simulate_before_submit.js';
const PROPOSER =
  process.env.PROPOSER ||
  'GBTKMKD6D3SB7LB5B4F2SO64B5GF2SROGK4LYGTNDARFB2WEJDMETWXI';
const SECRET_KEY = process.env.SECRET_KEY || '';
const SUBMIT = process.env.SUBMIT === '1';

// Minimal mapping of the contract's Error codes (1-19, see README "Error
// Codes") to a readable name + fix, used to explain failed simulations.
const ERROR_NAMES = {
  1: ['AlreadyInitialized', 'do not call initialize more than once'],
  2: ['Unauthorized', 'use the admin address as caller'],
  3: ['ProposalNotFound', 'use a proposal ID returned by propose_upgrade'],
  4: ['VotingClosed', 'only vote on / finalize Active proposals'],
  5: ['AlreadyVoted', 'each address votes exactly once per proposal'],
  6: ['NotQueued', 'only execute Queued proposals'],
  7: ['TimelockNotExpired', 'wait until time_until_executable returns 0'],
  8: [
    'ProposalDefeated',
    'never returned - finalize() returns ProposalStatus::Defeated as a success value',
  ],
  9: ['DescriptionTooLong', 'shorten the description to <= 256 bytes'],
  10: ['InvalidThreshold', 'use an approval_threshold_pct in 1-100'],
  11: ['InvalidTimelockDelay', 'use a timelock_delay >= 1'],
  12: ['InvalidQuorum', 'use a quorum >= 1'],
  13: ['ProposalFinalized', 'only cancel Active or Queued proposals'],
  14: ['NotInitialized', 'call initialize first'],
  15: ['Overflow', 'integer overflow - should not occur in normal operation'],
  16: ['VotingPeriodEnded', 'vote before the voting period ends'],
  17: ['VotingStillActive', 'wait until the voting period has ended'],
  18: ['EmptyDescription', 'provide a non-empty description (1-256 bytes)'],
  19: ['InvalidVotingPeriod', 'use a voting_period >= 1'],
};

/** Pull the numeric contract error code out of an RPC simulation error. */function extractContractErrorCode(simErrorText) {
  const numeric = /Integer\((\d+)\)/.exec(simErrorText || '');
  if (numeric) return Number(numeric[1]);
  const named = /Error\(Contract, ([A-Za-z]+)\)/.exec(simErrorText || '');
  if (named) {
    const found = Object.entries(ERROR_NAMES).find(
      ([, [name]]) => name === named[1]
    );
    if (found) return Number(found[0]);
  }
  return null;
}

/** Render a simulation failure as a readable message. */
function describeSimulationFailure(simErrorText) {
  const code = extractContractErrorCode(simErrorText);
  if (code === null || !ERROR_NAMES[code]) {
    return `simulation failed (no recognizable contract error code): ${simErrorText}`;
  }
  const [name, fix] = ERROR_NAMES[code];
  return `simulation failed with contract error ${code} (${name}). Fix: ${fix}`;
}

function buildArguments() {
  return [
    // proposer: Address
    new sdk.Address(PROPOSER).toScVal(),
    // target: Address
    new sdk.Address(TARGET_CONTRACT_ID).toScVal(),
    // new_wasm_hash: BytesN<32>
    xdr.ScVal.scvBytes(Buffer.from(NEW_WASM_HASH.replace(/^0x/, ''), 'hex')),
    // title: String (1-128 bytes)
    sdk.nativeToScVal(TITLE, { type: 'string' }),
    // description: String (1-256 bytes)
    sdk.nativeToScVal(DESCRIPTION, { type: 'string' }),
    // metadata_hash: BytesN<32>, all zeros when there is no off-chain metadata
    xdr.ScVal.scvBytes(Buffer.alloc(32)),
  ];
}

function buildTransaction(sourceAccount, args, auth) {
  const contract = new sdk.Contract(CONTRACT_ID);
  const operation = sdk.Operation.invokeContractFunction({
    contract: CONTRACT_ID,
    function: 'propose_upgrade',
    args,
    auth,
  });
  return (
    new sdk.TransactionBuilder(sourceAccount, {
      fee: sdk.BASE_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(operation)
      .setTimeout(0)
      .build()
  );
}

/**
 * Call the RPC simulateTransaction method directly (JSON-RPC over fetch),
 * returning a normalized { error?, results?, cost?, minResourceFee? } object.
 * Used as a fallback when the SDK's own response parser cannot handle the
 * transaction-data extension returned by newer protocol versions.
 */
async function rawSimulate(txBase64) {
  const response = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'simulateTransaction',
      params: { transaction: txBase64 },
    }),
  });
  const json = await response.json();
  if (json.error) {
    throw new Error(json.error.message || JSON.stringify(json.error));
  }
  const result = json.result || {};
  return {
    error: result.error || null,
    results: result.results || [],
    cost: result.cost || null,
    minResourceFee: result.minFee !== undefined ? result.minFee : undefined,
  };
}

async function main() {
  const server = new sdk.rpc.Server(RPC_URL);

  const keypair = SECRET_KEY ? sdk.Keypair.fromSecret(SECRET_KEY) : null;
  const proposerKeypair = keypair;
  const sourcePubkey = keypair ? keypair.publicKey() : PROPOSER;

  let sourceAccount;
  try {
    const account = await server.getAccount(sourcePubkey);
    sourceAccount = new sdk.Account(account.id, account.sequence);
  } catch {
    // Simulation does not require a funded account or a valid sequence number.
    sourceAccount = new sdk.Account(sourcePubkey, '0');
  }

  const args = buildArguments();
  const tx = buildTransaction(sourceAccount, args, []);

  console.log('simulating propose_upgrade against', CONTRACT_ID);
  console.log('  target:', TARGET_CONTRACT_ID);
  console.log('  new wasm hash:', NEW_WASM_HASH);
  console.log('  proposer:', PROPOSER);

  let sim;
  try {
    sim = await server.simulateTransaction(tx);
  } catch (err) {
    // Some RPC/protocol versions return transaction-data extensions that
    // older SDK parsers reject. Fall back to the raw JSON-RPC simulation
    // response, which carries the same error/result information.
    try {
      sim = await rawSimulate(tx.toXDR().toString('base64'));
    } catch (requestError) {
      console.error(`simulateTransaction failed: ${requestError.message}`);
      process.exit(1);
    }
  }

  if (sim.error) {
    console.error(describeSimulationFailure(sim.error));
    console.error('not submitting: simulation failed.');
    process.exit(1);
  }

  let proposalId = '<no return value>';
  try {
    const returnValue = xdr.ScVal.fromXDR(sim.results[0].xdr, 'base64');
    proposalId = sdk.scValToNative(returnValue).toString();
  } catch {
    /* keep the placeholder when the return value cannot be decoded */
  }

  console.log('simulation succeeded.');
  console.log(`  result: propose_upgrade returns proposal ID ${proposalId}`);
  console.log(`  cpu instructions: ${sim.cost?.cpuInstructions ?? 'n/a'}`);
  console.log(`  minimum resource fee: ${sim.minResourceFee ?? 'n/a'} stroops`);

  if (!SUBMIT || !proposerKeypair) {
    console.log(
      'not submitting: set SUBMIT=1 and SECRET_KEY=<proposer seed> to broadcast.'
    );
    return;
  }

  // Attach the Soroban authorization entry that satisfies the contract's
  // `proposer.require_auth()` check before submitting.
  const latest = await server.getLatestLedger();
  const sequence = latest.sequence ?? latest.latestLedger ?? latest.ledger ?? 0;
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new sdk.Address(CONTRACT_ID).toScAddress(),
        functionName: 'propose_upgrade',
        args,
      })
    ),
    subInvocations: [],
  });
  const authEntry = await sdk.authorizeInvocation(
    proposerKeypair,
    sequence + 1000,
    invocation,
    proposerKeypair.publicKey(),
    NETWORK_PASSPHRASE
  );

  const txWithAuth = buildTransaction(sourceAccount, args, [authEntry]);
  let prepared;
  try {
    prepared = await server.prepareTransaction(txWithAuth);
  } catch (err) {
    console.error(`could not prepare transaction for submission: ${err.message}`);
    process.exit(1);
  }

  prepared.sign(proposerKeypair);

  const sent = await server.sendTransaction(prepared);
  console.log(`submission status: ${sent.status}`);
  console.log(`transaction hash: ${sent.hash}`);

  if (sent.status === 'ERROR') {
    console.error(`transaction failed: ${sent.errorResultXdr ?? 'no error XDR'}`);
    process.exit(1);
  }
  console.log('transaction submitted successfully.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.stack || err.message || err);
    process.exit(1);
  });
}

module.exports = {
  describeSimulationFailure,
  extractContractErrorCode,
  buildArguments,
  buildTransaction,
};
