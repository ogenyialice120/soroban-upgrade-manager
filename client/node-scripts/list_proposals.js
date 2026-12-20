#!/usr/bin/env node
/**
 * list_proposals.js
 *
 * Read-only script: lists all governance proposals from the Soroban Upgrade Manager.
 * Iterates proposal IDs from 0 until ProposalNotFound (error code 3).
 *
 * Environment variables:
 *   CONTRACT_ID           (required) Upgrade manager contract address
 *   RPC_URL               (optional) Soroban RPC URL (default: testnet)
 *   NETWORK_PASSPHRASE    (optional) Network passphrase (default: testnet)
 *
 * Usage:
 *   CONTRACT_ID=C... node list_proposals.js
 */

"use strict";

const {
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  rpc,
  Keypair,
} = require("@stellar/stellar-sdk");

const RPC_URL =
  process.env.RPC_URL ?? "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE =
  process.env.NETWORK_PASSPHRASE ?? Networks.TESTNET;
const CONTRACT_ID = process.env.CONTRACT_ID;

// A well-known funded account used only as fee source for simulation.
// Simulation does not submit a transaction, so no real fee is charged.
const SIM_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

if (!CONTRACT_ID) {
  console.error("Error: CONTRACT_ID environment variable is required.");
  console.error("  export CONTRACT_ID=C...");
  console.error("  node list_proposals.js");
  process.exit(1);
}

const server = new rpc.Server(RPC_URL, { allowHttp: false });
const contract = new Contract(CONTRACT_ID);

/**
 * Fetch a single proposal by ID using read-only simulation.
 * Returns the proposal object, or null if ProposalNotFound.
 * Throws for unexpected errors.
 */
async function getProposal(proposalId) {
  const account = await server.getAccount(SIM_SOURCE);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      contract.call("get_proposal", nativeToScVal(proposalId, { type: "u32" }))
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);

  if (rpc.Api.isSimulationError(sim)) {
    // ProposalNotFound is error code 3; check if the error message contains it
    const msg = sim.error ?? "";
    if (msg.includes("3") || msg.toLowerCase().includes("proposalnotfound")) {
      return null; // signals end of iteration
    }
    throw new Error(`Simulation error for proposal ${proposalId}: ${msg}`);
  }

  const result = sim.result;
  if (!result) return null;

  const native = scValToNative(result.retval);
  return native;
}

/**
 * Map a proposal status (from XDR) to a readable string.
 */
function statusLabel(status) {
  if (typeof status === "string") return status;
  if (typeof status === "object" && status !== null) {
    const keys = Object.keys(status);
    if (keys.length > 0) return keys[0];
  }
  return String(status);
}

/**
 * Truncate a string to max length, appending "…" if truncated.
 */
function trunc(str, max) {
  const s = String(str ?? "");
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/**
 * Print a table row.
 */
function row(id, status, yes, no, target, description) {
  const idStr = String(id).padEnd(4);
  const statusStr = String(status).padEnd(10);
  const yesStr = String(yes).padEnd(5);
  const noStr = String(no).padEnd(5);
  const targetStr = trunc(target, 20).padEnd(20);
  const descStr = trunc(description, 40);
  console.log(`${idStr} ${statusStr} ${yesStr} ${noStr} ${targetStr} ${descStr}`);
}

async function main() {
  console.log(`Upgrade Manager: ${CONTRACT_ID}`);
  console.log(`RPC:             ${RPC_URL}`);
  console.log("");
  console.log(
    "ID   Status     Yes   No    Target               Description"
  );
  console.log(
    "---- ---------- ----- ----- -------------------- ----------------------------------------"
  );

  let found = 0;
  for (let id = 0; id < 1000; id++) {
    let proposal;
    try {
      proposal = await getProposal(id);
    } catch (err) {
      // If this looks like a "not found" error from the contract, stop.
      const msg = String(err?.message ?? "");
      if (
        msg.includes("ProposalNotFound") ||
        msg.includes("Error(Contract, #3)") ||
        (msg.includes("3") && msg.toLowerCase().includes("contract"))
      ) {
        break;
      }
      console.error(`Warning: unexpected error at proposal ${id}: ${msg}`);
      break;
    }

    if (proposal === null) break;

    found++;
    row(
      id,
      statusLabel(proposal.status),
      proposal.yes_votes ?? proposal.yesVotes ?? 0,
      proposal.no_votes ?? proposal.noVotes ?? 0,
      proposal.target ?? "",
      proposal.description ?? ""
    );
  }

  if (found === 0) {
    console.log("(no proposals found)");
  } else {
    console.log("");
    console.log(`Total: ${found} proposal(s)`);
  }
}

main().catch((err) => {
  console.error("Fatal:", err.message ?? err);
  process.exit(1);
});
