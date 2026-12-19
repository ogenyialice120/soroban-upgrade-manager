#!/usr/bin/env node
/**
 * propose_and_vote.js
 *
 * Demonstrates how to call propose_upgrade and vote on the Soroban Upgrade
 * Manager contract from Node.js using @stellar/stellar-sdk.
 *
 * Required environment variables:
 *   SECRET_KEY      — Stellar secret key (S...) for the proposer/voter account.
 *                     The account must be funded on testnet.
 *   CONTRACT_ID     — Bech32 contract ID (C...) of the deployed upgrade-manager.
 *   TARGET_ID       — Bech32 contract ID (C...) of the target contract to upgrade.
 *   NEW_WASM_HASH   — 64-character hex SHA-256 hash of the already-uploaded WASM.
 *
 * Optional environment variables:
 *   RPC_URL         — Soroban RPC endpoint (default: https://soroban-testnet.stellar.org).
 *   NETWORK_PASSPHRASE — Network passphrase (default: "Test SDF Network ; September 2015").
 *   PROPOSAL_ID     — If set, skip propose_upgrade and vote on this existing proposal ID.
 *
 * Usage:
 *   npm install
 *   SECRET_KEY=S... CONTRACT_ID=C... TARGET_ID=C... NEW_WASM_HASH=<hex> node propose_and_vote.js
 *
 * What the script does:
 *   1. Loads the account from SECRET_KEY.
 *   2. Calls propose_upgrade(proposer, target, new_wasm_hash, title, description, metadata_hash).
 *   3. Prints the new proposal ID.
 *   4. Calls vote(voter, proposal_id, approve=true).
 *   5. Prints the vote result.
 */

"use strict";

const {
  Keypair,
  Contract,
  SorobanRpc,
  TransactionBuilder,
  Networks,
  BASE_FEE,
  xdr,
  Address,
  nativeToScVal,
  scValToNative,
} = require("@stellar/stellar-sdk");

// ---------------------------------------------------------------------------
// Configuration — read from environment variables
// ---------------------------------------------------------------------------

const RPC_URL =
  process.env.RPC_URL || "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE =
  process.env.NETWORK_PASSPHRASE || Networks.TESTNET;

const SECRET_KEY = process.env.SECRET_KEY;
const CONTRACT_ID = process.env.CONTRACT_ID;
const TARGET_ID = process.env.TARGET_ID;
const NEW_WASM_HASH = process.env.NEW_WASM_HASH;
const EXISTING_PROPOSAL_ID =
  process.env.PROPOSAL_ID !== undefined
    ? BigInt(process.env.PROPOSAL_ID)
    : null;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function validateEnv() {
  const missing = [];
  if (!SECRET_KEY) missing.push("SECRET_KEY");
  if (!CONTRACT_ID) missing.push("CONTRACT_ID");
  if (EXISTING_PROPOSAL_ID === null) {
    // propose_upgrade requires these when no existing proposal ID is given
    if (!TARGET_ID) missing.push("TARGET_ID");
    if (!NEW_WASM_HASH) missing.push("NEW_WASM_HASH");
  }
  if (missing.length > 0) {
    console.error("Missing required environment variables:", missing.join(", "));
    console.error(
      "Usage: SECRET_KEY=S... CONTRACT_ID=C... TARGET_ID=C... NEW_WASM_HASH=<hex> node propose_and_vote.js"
    );
    process.exit(1);
  }

  if (NEW_WASM_HASH && !/^[0-9a-fA-F]{64}$/.test(NEW_WASM_HASH)) {
    console.error("NEW_WASM_HASH must be a 64-character hex string (32 bytes).");
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Simulate a transaction and then submit it. Returns the result XDR.
 *
 * The simulation step is required by Soroban: it determines the footprint
 * (ledger entries the transaction will read/write) which must be included in
 * the signed transaction.
 */
async function simulateAndSubmit(server, transaction, keypair) {
  // Simulate to get the footprint and resource fee.
  const simResult = await server.simulateTransaction(transaction);
  if (SorobanRpc.Api.isSimulationError(simResult)) {
    throw new Error(`Simulation failed: ${simResult.error}`);
  }

  // Assemble the final transaction with the simulation result.
  const assembled = SorobanRpc.assembleTransaction(
    transaction,
    simResult
  ).build();

  assembled.sign(keypair);

  // Submit and wait for confirmation.
  const sendResponse = await server.sendTransaction(assembled);
  if (sendResponse.status === "ERROR") {
    throw new Error(
      `Send failed: ${JSON.stringify(sendResponse.errorResult)}`
    );
  }

  const hash = sendResponse.hash;
  console.log(`  Transaction submitted: ${hash}`);

  // Poll until the transaction is included in a ledger.
  let getResponse;
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    getResponse = await server.getTransaction(hash);
    if (getResponse.status !== SorobanRpc.Api.GetTransactionStatus.NOT_FOUND) {
      break;
    }
    process.stdout.write(".");
  }
  console.log();

  if (
    getResponse.status !== SorobanRpc.Api.GetTransactionStatus.SUCCESS
  ) {
    throw new Error(
      `Transaction ${hash} failed with status: ${getResponse.status}\n` +
        `Result XDR: ${getResponse.resultXdr}`
    );
  }

  return getResponse;
}

/** Hex string → Uint8Array */
function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

/** Encode a 32-byte Uint8Array as an ScVal bytes_N<32> */
function bytes32ToScVal(bytes) {
  return xdr.ScVal.scvBytes(Buffer.from(bytes));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// propose_upgrade
// ---------------------------------------------------------------------------

/**
 * Calls propose_upgrade on the upgrade-manager contract.
 *
 * @param {SorobanRpc.Server} server
 * @param {Contract} contract
 * @param {Keypair} keypair
 * @param {object} account  — Stellar account (from server.getAccount)
 * @returns {bigint} The new proposal ID
 */
async function proposeUpgrade(server, contract, keypair, account) {
  console.log("\n── propose_upgrade ──────────────────────────────────────────");
  console.log("  Proposer:     ", keypair.publicKey());
  console.log("  Target:       ", TARGET_ID);
  console.log("  New WASM hash:", NEW_WASM_HASH);

  const wasmHashBytes = hexToBytes(NEW_WASM_HASH);

  // Encode arguments as Soroban XDR values.
  // propose_upgrade(proposer, target, new_wasm_hash, title, description, metadata_hash)
  const args = [
    // proposer — Address
    new Address(keypair.publicKey()).toScVal(),
    // target — Address
    new Address(TARGET_ID).toScVal(),
    // new_wasm_hash — BytesN<32>
    bytes32ToScVal(wasmHashBytes),
    // title — String (1-128 bytes)
    nativeToScVal("Upgrade via Node.js script", { type: "string" }),
    // description — String (1-256 bytes)
    nativeToScVal(
      "Automated upgrade proposal submitted by propose_and_vote.js",
      { type: "string" }
    ),
    // metadata_hash — BytesN<32> — all zeros means no off-chain metadata
    bytes32ToScVal(new Uint8Array(32)),
  ];

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call("propose_upgrade", ...args))
    .setTimeout(30)
    .build();

  const response = await simulateAndSubmit(server, tx, keypair);

  // The return value is a u64 proposal ID encoded in the result XDR.
  const resultValue = response.returnValue;
  // propose_upgrade returns Result<u64, Error>; the success variant wraps the u64.
  // scValToNative converts the XDR to a JS native value.
  const proposalId = scValToNative(resultValue);
  console.log(`  ✓ Proposal created with ID: ${proposalId}`);
  return BigInt(proposalId);
}

// ---------------------------------------------------------------------------
// vote
// ---------------------------------------------------------------------------

/**
 * Calls vote on the upgrade-manager contract.
 *
 * @param {SorobanRpc.Server} server
 * @param {Contract} contract
 * @param {Keypair} keypair
 * @param {object} account  — Stellar account (must be refreshed after propose_upgrade)
 * @param {bigint} proposalId
 * @param {boolean} approve — true for YES, false for NO
 */
async function castVote(
  server,
  contract,
  keypair,
  account,
  proposalId,
  approve
) {
  console.log("\n── vote ─────────────────────────────────────────────────────");
  console.log("  Voter:       ", keypair.publicKey());
  console.log("  Proposal ID: ", proposalId.toString());
  console.log("  Approve:     ", approve);

  // vote(voter, proposal_id, approve)
  const args = [
    new Address(keypair.publicKey()).toScVal(),
    nativeToScVal(proposalId, { type: "u64" }),
    nativeToScVal(approve, { type: "bool" }),
  ];

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call("vote", ...args))
    .setTimeout(30)
    .build();

  await simulateAndSubmit(server, tx, keypair);
  console.log(`  ✓ Vote cast (approve=${approve}) on proposal ${proposalId}`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  validateEnv();

  const keypair = Keypair.fromSecret(SECRET_KEY);
  const server = new SorobanRpc.Server(RPC_URL);
  const contract = new Contract(CONTRACT_ID);

  console.log("Soroban Upgrade Manager — propose_and_vote.js");
  console.log("=============================================");
  console.log("RPC URL:     ", RPC_URL);
  console.log("Contract ID: ", CONTRACT_ID);
  console.log("Public key:  ", keypair.publicKey());

  // Load the account to get the current sequence number.
  let account = await server.getAccount(keypair.publicKey());

  let proposalId;

  if (EXISTING_PROPOSAL_ID !== null) {
    // Skip proposal creation and vote on an existing proposal.
    console.log(
      `\nUsing existing proposal ID ${EXISTING_PROPOSAL_ID} (PROPOSAL_ID env var is set).`
    );
    proposalId = EXISTING_PROPOSAL_ID;
  } else {
    proposalId = await proposeUpgrade(server, contract, keypair, account);
    // Refresh the account sequence number before the next transaction.
    account = await server.getAccount(keypair.publicKey());
  }

  await castVote(server, contract, keypair, account, proposalId, true);

  console.log("\n=============================================");
  console.log("Done.");
  console.log("  Proposal ID:", proposalId.toString());
  console.log("  Vote:        YES (approve=true)");
  console.log(
    "\nNote: voting is open only while ledger.sequence() <= voting_ends_at."
  );
  console.log(
    "      Call finalize(proposal_id) after the voting period ends, then"
  );
  console.log(
    "      wait for the timelock and call execute(proposal_id) to apply the upgrade."
  );
}

main().catch((err) => {
  console.error("\nFatal error:", err.message || err);
  process.exit(1);
});
