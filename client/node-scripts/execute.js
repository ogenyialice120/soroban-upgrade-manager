#!/usr/bin/env node
/**
 * execute.js — Execute a queued upgrade on the Soroban Upgrade Manager.
 *
 * Before calling execute, this script first calls time_until_executable(proposal_id).
 * If the timelock has not expired (result > 0), it prints how many ledgers remain
 * and exits without submitting a transaction. If the timelock has expired (result = 0
 * and status is Queued), it calls execute(proposal_id).
 *
 * Usage:
 *   node execute.js
 *
 * Environment variables:
 *   CONTRACT_ID         — Bech32m contract address of the deployed upgrade manager (required)
 *   PROPOSAL_ID         — Numeric proposal ID to execute (required; also accepted as first CLI arg)
 *   SECRET_KEY          — Stellar secret key (S…) used to sign and pay fees (required)
 *   RPC_URL             — Soroban RPC endpoint (default: https://soroban-testnet.stellar.org)
 *   NETWORK_PASSPHRASE  — Network passphrase (default: Test SDF Network ; September 2015)
 *
 * Prerequisites:
 *   npm install @stellar/stellar-sdk
 *
 * Error codes you may see:
 *    7  TimelockNotExpired — timelock has not elapsed; use time_until_executable first (this script does)
 *    6  NotQueued          — proposal is not Queued (may be Active, Defeated, Executed, or Cancelled)
 *    3  ProposalNotFound   — the PROPOSAL_ID does not exist
 */

"use strict";

const {
  Keypair,
  SorobanRpc,
  TransactionBuilder,
  BASE_FEE,
  xdr,
  nativeToScVal,
  scValToNative,
  Address,
} = require("@stellar/stellar-sdk");

// ---------------------------------------------------------------------------
// Configuration — read from environment (or CLI arg for proposal ID)
// ---------------------------------------------------------------------------

const RPC_URL =
  process.env.RPC_URL || "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE =
  process.env.NETWORK_PASSPHRASE ||
  "Test SDF Network ; September 2015";
const CONTRACT_ID = process.env.CONTRACT_ID;
const SECRET_KEY = process.env.SECRET_KEY;
const PROPOSAL_ID_RAW = process.env.PROPOSAL_ID || process.argv[2];

// ---------------------------------------------------------------------------
// Error decoder — maps contract error codes to human-readable messages
// ---------------------------------------------------------------------------

const ERROR_MESSAGES = {
  1: "AlreadyInitialized — contract has already been initialised",
  2: "Unauthorized — caller is not the admin",
  3: "ProposalNotFound — the proposal ID does not exist",
  4: "VotingClosed — proposal is not Active",
  5: "AlreadyVoted — this address has already voted on the proposal",
  6: "NotQueued — proposal is not in the Queued state (may be Active, Defeated, Executed, or Cancelled)",
  7: "TimelockNotExpired — the timelock delay has not yet elapsed; check time_until_executable",
  8: "ProposalDefeated — never returned; finalize returns ProposalStatus::Defeated as a success value instead",
  9: "DescriptionTooLong — description exceeds 256 bytes",
  10: "InvalidThreshold — approval_threshold_pct must be 1–100",
  11: "InvalidTimelockDelay — timelock_delay must be >= 1",
  12: "InvalidQuorum — quorum must be >= 1",
  13: "ProposalFinalized — proposal is already Executed, Cancelled, or Defeated",
  14: "NotInitialized — call initialize() before any other function",
  15: "Overflow — arithmetic overflow in ledger or vote count",
  16: "VotingPeriodEnded — voting window has closed; no more votes accepted",
  17: "VotingStillActive — voting period has not ended yet",
  18: "EmptyDescription — description must not be empty",
  19: "InvalidVotingPeriod — voting_period must be >= 1",
};

/** Decode a contract error from a simulation or transaction result. */
function decodeError(err) {
  const raw = String(err?.message || err?.error || err);

  // Look for a contract error code embedded in the error string.
  const codeMatch = raw.match(/#(\d+)/);
  if (codeMatch) {
    const code = parseInt(codeMatch[1], 10);
    const explanation = ERROR_MESSAGES[code];
    if (explanation) {
      return `Contract error ${code}: ${explanation}`;
    }
    return `Contract error ${code} (unknown code)`;
  }
  return raw;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Simulate a read-only call and return the decoded return value.
 * Uses simulateTransaction — no fee, no submission.
 */
async function simulateReadOnly(server, account, contractId, functionName, args, networkPassphrase) {
  const contract = new Address(contractId).toScAddress();
  const operation = xdr.Operation.fromXDR(
    new xdr.Operation({
      sourceAccount: null,
      body: xdr.OperationBody.invokeHostFunction(
        new xdr.InvokeHostFunctionOp({
          hostFunction: xdr.HostFunction.hostFunctionTypeInvokeContract(
            new xdr.InvokeContractArgs({
              contractAddress: contract,
              functionName: xdr.ScSymbol.fromXDR(
                Buffer.from(functionName, "utf8")
              ),
              args,
            })
          ),
          auth: [],
        })
      ),
    }).toXDR()
  );

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(30)
    .build();

  const simResult = await server.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(simResult)) {
    throw new Error(decodeError(simResult));
  }
  return { simResult, returnValue: simResult.result?.retval };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  // --- Validate required env vars ---
  if (!CONTRACT_ID) {
    console.error("ERROR: CONTRACT_ID environment variable is not set.");
    console.error(
      "  Example: export CONTRACT_ID=CCSOYARHTTTE6I5WT27EHGQEHZZMNI6KNT6SCTWDYIK6TDJ3HA3RLYDW"
    );
    process.exit(1);
  }
  if (!SECRET_KEY) {
    console.error("ERROR: SECRET_KEY environment variable is not set.");
    console.error("  Example: export SECRET_KEY=SXXXXX...");
    process.exit(1);
  }
  if (PROPOSAL_ID_RAW === undefined || PROPOSAL_ID_RAW === null || PROPOSAL_ID_RAW === "") {
    console.error("ERROR: PROPOSAL_ID is not set.");
    console.error(
      "  Set it via: export PROPOSAL_ID=0  or pass it as the first argument."
    );
    process.exit(1);
  }

  const proposalId = parseInt(PROPOSAL_ID_RAW, 10);
  if (isNaN(proposalId) || proposalId < 0) {
    console.error(
      `ERROR: PROPOSAL_ID "${PROPOSAL_ID_RAW}" is not a valid non-negative integer.`
    );
    process.exit(1);
  }

  console.log(`RPC URL          : ${RPC_URL}`);
  console.log(`Contract ID      : ${CONTRACT_ID}`);
  console.log(`Proposal ID      : ${proposalId}`);
  console.log("");

  const keypair = Keypair.fromSecret(SECRET_KEY);
  const sourceAddress = keypair.publicKey();
  console.log(`Source account   : ${sourceAddress}`);

  const server = new SorobanRpc.Server(RPC_URL, { allowHttp: false });

  // --- Load source account ---
  let account;
  try {
    account = await server.getAccount(sourceAddress);
  } catch (err) {
    console.error(
      `ERROR: Could not load account ${sourceAddress}: ${err.message || err}`
    );
    console.error(
      "  Make sure the account is funded: stellar keys fund <key> --network testnet"
    );
    process.exit(1);
  }

  // --- Step 1: Call time_until_executable(proposal_id) ---
  // This is a read-only check. If the result is > 0, we print the remaining
  // ledgers and exit without submitting an execute transaction.
  console.log("Checking time_until_executable...");
  const proposalIdScVal = nativeToScVal(proposalId, { type: "u64" });

  let ledgersRemaining;
  try {
    const { returnValue } = await simulateReadOnly(
      server,
      account,
      CONTRACT_ID,
      "time_until_executable",
      [proposalIdScVal],
      NETWORK_PASSPHRASE
    );
    if (!returnValue) {
      console.error("ERROR: time_until_executable returned no value.");
      process.exit(1);
    }
    ledgersRemaining = Number(scValToNative(returnValue));
  } catch (err) {
    console.error(`ERROR calling time_until_executable: ${decodeError(err)}`);
    console.error(
      "  Possible causes: proposal does not exist (ProposalNotFound), proposal is not Queued (NotQueued), or contract not initialized (NotInitialized)."
    );
    process.exit(1);
  }

  console.log(`Ledgers until executable : ${ledgersRemaining}`);

  if (ledgersRemaining > 0) {
    // At ~5 seconds per ledger, give an approximate real-time estimate.
    const secondsRemaining = ledgersRemaining * 5;
    const minutesRemaining = Math.ceil(secondsRemaining / 60);
    console.log(
      `\n⏳ Timelock has not expired yet.`
    );
    console.log(
      `   Wait ${ledgersRemaining} more ledger(s) (~${minutesRemaining} minute(s)) before executing.`
    );
    console.log(
      `   Re-run this script after the timelock expires.`
    );
    process.exit(0);
  }

  // ledgersRemaining === 0 — timelock has expired (or proposal is not Queued,
  // which execute() will reject with NotQueued).
  console.log("Timelock has expired (or proposal is not Queued — execute will check).");
  console.log("");

  // --- Step 2: Build the execute transaction ---
  // execute(proposal_id: u64) — anyone can call after the timelock expires.
  const contract = new Address(CONTRACT_ID).toScAddress();
  const executeOperation = xdr.Operation.fromXDR(
    new xdr.Operation({
      sourceAccount: null,
      body: xdr.OperationBody.invokeHostFunction(
        new xdr.InvokeHostFunctionOp({
          hostFunction: xdr.HostFunction.hostFunctionTypeInvokeContract(
            new xdr.InvokeContractArgs({
              contractAddress: contract,
              functionName: xdr.ScSymbol.fromXDR(
                Buffer.from("execute", "utf8")
              ),
              args: [proposalIdScVal],
            })
          ),
          auth: [],
        })
      ),
    }).toXDR()
  );

  // Reload account sequence (may have advanced since the simulation step)
  account = await server.getAccount(sourceAddress);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(executeOperation)
    .setTimeout(30)
    .build();

  // --- Simulate execute before submitting ---
  console.log("Simulating execute transaction...");
  let simResult;
  try {
    simResult = await server.simulateTransaction(tx);
  } catch (err) {
    console.error(`ERROR during simulation: ${decodeError(err)}`);
    process.exit(1);
  }

  if (SorobanRpc.Api.isSimulationError(simResult)) {
    console.error(`ERROR: Simulation failed — ${decodeError(simResult)}`);
    process.exit(1);
  }

  // --- Prepare, sign, and submit ---
  const preparedTx = SorobanRpc.assembleTransaction(tx, simResult).build();
  preparedTx.sign(keypair);

  console.log("Submitting execute transaction...");
  let sendResult;
  try {
    sendResult = await server.sendTransaction(preparedTx);
  } catch (err) {
    console.error(`ERROR sending transaction: ${decodeError(err)}`);
    process.exit(1);
  }

  if (sendResult.status === "ERROR") {
    console.error(`ERROR: Transaction rejected — ${decodeError(sendResult)}`);
    process.exit(1);
  }

  // --- Poll for confirmation ---
  const txHash = sendResult.hash;
  console.log(`Transaction hash : ${txHash}`);
  console.log("Waiting for confirmation...");

  let txResult;
  for (let attempts = 0; attempts < 20; attempts++) {
    await sleep(3000);
    try {
      txResult = await server.getTransaction(txHash);
    } catch (err) {
      console.error(`ERROR polling transaction: ${err.message || err}`);
      process.exit(1);
    }
    if (txResult.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
      break;
    }
    if (txResult.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
      console.error(`ERROR: Transaction FAILED.`);
      if (txResult.resultXdr) {
        console.error(`  Result XDR: ${txResult.resultXdr.toXDR("base64")}`);
      }
      process.exit(1);
    }
    process.stdout.write(".");
  }
  console.log("");

  if (txResult.status !== SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
    console.error(
      "ERROR: Transaction did not confirm within the polling window."
    );
    process.exit(1);
  }

  console.log(
    `\n✅ execute() succeeded. Proposal ${proposalId} is now Executed.`
  );
  console.log(
    "  The target contract's WASM has been replaced with the new version."
  );
}

main().catch((err) => {
  console.error(`Unexpected error: ${err.message || err}`);
  process.exit(1);
});
