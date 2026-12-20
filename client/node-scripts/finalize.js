#!/usr/bin/env node
/**
 * finalize.js — Finalize a governance proposal on the Soroban Upgrade Manager.
 *
 * Calls `finalize(proposal_id)` on the upgrade manager contract and prints
 * the result: `Queued` (vote passed) or `Defeated` (vote failed).
 *
 * Usage:
 *   node finalize.js
 *
 * Environment variables:
 *   CONTRACT_ID         — Bech32m contract address of the deployed upgrade manager (required)
 *   PROPOSAL_ID         — Numeric proposal ID to finalize (required; also accepted as first CLI arg)
 *   SECRET_KEY          — Stellar secret key (S…) used to sign and pay fees (required)
 *   RPC_URL             — Soroban RPC endpoint (default: https://soroban-testnet.stellar.org)
 *   NETWORK_PASSPHRASE  — Network passphrase (default: Test SDF Network ; September 2015)
 *
 * Prerequisites:
 *   npm install @stellar/stellar-sdk
 *
 * Error codes you may see:
 *   17  VotingStillActive — voting period has not ended yet; wait and retry
 *    4  VotingClosed      — proposal is no longer Active (already finalized or cancelled)
 *    3  ProposalNotFound  — the PROPOSAL_ID does not exist
 */

"use strict";

const {
  Keypair,
  SorobanRpc,
  TransactionBuilder,
  Networks,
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
  4: "VotingClosed — proposal is not Active (already finalized or cancelled)",
  5: "AlreadyVoted — this address has already voted on the proposal",
  6: "NotQueued — proposal is not in the Queued state",
  7: "TimelockNotExpired — timelock has not yet elapsed",
  8: "ProposalDefeated — never returned; finalize returns ProposalStatus::Defeated as a success value instead",
  9: "DescriptionTooLong — description exceeds 256 bytes",
  10: "InvalidThreshold — approval_threshold_pct must be 1–100",
  11: "InvalidTimelockDelay — timelock_delay must be >= 1",
  12: "InvalidQuorum — quorum must be >= 1",
  13: "ProposalFinalized — proposal is already Executed, Cancelled, or Defeated",
  14: "NotInitialized — call initialize() before any other function",
  15: "Overflow — arithmetic overflow in ledger or vote count",
  16: "VotingPeriodEnded — voting window has closed; no more votes accepted",
  17: "VotingStillActive — voting period has not ended yet; wait and retry",
  18: "EmptyDescription — description must not be empty",
  19: "InvalidVotingPeriod — voting_period must be >= 1",
};

/** Decode a contract error from a simulation or transaction result. */
function decodeError(err) {
  // SorobanRpc simulation error: err.events or err.error
  const raw = String(err?.message || err?.error || err);

  // Look for a contract error code embedded in the error string.
  // Soroban encodes contract errors as "Error(Contract, #N)" or similar.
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
    console.error("  Set it via: export PROPOSAL_ID=0  or pass it as the first argument.");
    process.exit(1);
  }

  const proposalId = parseInt(PROPOSAL_ID_RAW, 10);
  if (isNaN(proposalId) || proposalId < 0) {
    console.error(`ERROR: PROPOSAL_ID "${PROPOSAL_ID_RAW}" is not a valid non-negative integer.`);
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
    console.error(`ERROR: Could not load account ${sourceAddress}: ${err.message || err}`);
    console.error(
      "  Make sure the account is funded: stellar keys fund <key> --network testnet"
    );
    process.exit(1);
  }

  // --- Build the finalize transaction ---
  // finalize(proposal_id: u64) — anyone can call, no special auth required.
  const proposalIdScVal = nativeToScVal(proposalId, { type: "u64" });

  const contract = new Address(CONTRACT_ID).toScAddress();
  const operation = xdr.Operation.fromXDR(
    new xdr.Operation({
      sourceAccount: null,
      body: xdr.OperationBody.invokeHostFunction(
        new xdr.InvokeHostFunctionOp({
          hostFunction: xdr.HostFunction.hostFunctionTypeInvokeContract(
            new xdr.InvokeContractArgs({
              contractAddress: contract,
              functionName: xdr.ScSymbol.fromXDR(
                Buffer.from("finalize", "utf8")
              ),
              args: [proposalIdScVal],
            })
          ),
          auth: [],
        })
      ),
    }).toXDR()
  );

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(30)
    .build();

  // --- Simulate to check for errors before submitting ---
  console.log("Simulating transaction...");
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

  // --- Prepare and submit ---
  const preparedTx = SorobanRpc.assembleTransaction(tx, simResult).build();
  preparedTx.sign(keypair);

  console.log("Submitting transaction...");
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
    console.error("ERROR: Transaction did not confirm within the polling window.");
    process.exit(1);
  }

  // --- Decode the return value (ProposalStatus: Queued or Defeated) ---
  // Depending on the SDK version, txResult.returnValue is either an ScVal
  // object or its base64 XDR string. ProposalStatus is a Soroban enum, which
  // encodes as a Vec whose first element is the variant symbol ("Queued" or
  // "Defeated"). scValToNative therefore yields an array like ["Queued"].
  let scVal = txResult.returnValue;
  if (typeof scVal === "string") {
    try {
      scVal = xdr.ScVal.fromXDR(scVal, "base64");
    } catch (_) {
      scVal = undefined;
    }
  }

  let statusStr = "(unknown)";
  if (scVal) {
    try {
      const native = scValToNative(scVal);
      if (typeof native === "string") {
        statusStr = native;
      } else if (Array.isArray(native) && typeof native[0] === "string") {
        statusStr = native[0];
      } else if (native && typeof native === "object") {
        // Enum variant may surface as { Queued: undefined } or similar
        statusStr = Object.keys(native)[0] ?? JSON.stringify(native);
      } else {
        statusStr = String(native);
      }
    } catch (_) {
      // Fall back to raw XDR inspection for Soroban enum types
      try {
        if (scVal.switch().name === "scvVec") {
          const vec = scVal.vec();
          if (vec && vec.length > 0 && typeof vec[0].sym === "function") {
            statusStr = vec[0].sym();
          }
        }
      } catch (_) {
        // Leave statusStr as "(unknown)".
      }
    }
  }

  console.log(`\nFinalization result: ${statusStr}`);

  if (statusStr === "Queued") {
    console.log(
      "  ✅ Proposal is Queued. Wait for the timelock to expire, then run execute.js."
    );
  } else if (statusStr === "Defeated") {
    console.log(
      "  ❌ Proposal is Defeated. The vote did not meet quorum or threshold."
    );
  } else {
    console.log(
      `  ℹ️  Raw return value: ${scVal && scVal.toXDR ? scVal.toXDR("base64") : JSON.stringify(txResult.returnValue)}`
    );
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((err) => {
  console.error(`Unexpected error: ${err.message || err}`);
  process.exit(1);
});
