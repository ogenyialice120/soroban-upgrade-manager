# TypeScript Bindings — Soroban Upgrade Manager

Typed TypeScript client for the Soroban Upgrade Manager contract. The structure and patterns mirror what `stellar contract bindings typescript` produces: a class-based wrapper around `@stellar/stellar-sdk` that handles transaction building, simulation, signing, and submission for every contract function.

---

## Prerequisites

- Node.js 18 or later
- npm 9 or later
- A deployed instance of the upgrade manager contract (testnet or mainnet)

---

## Installation

```bash
cd client/typescript-bindings
npm install
```

---

## Build

```bash
npm run build
```

Compiled JavaScript and declaration files are written to `dist/`. Import from `dist/index.js` or reference types from `dist/index.d.ts`.

To type-check without emitting output:

```bash
npm run typecheck
```

---

## Regenerating bindings after contract changes

When the contract interface changes, regenerate bindings with the Stellar CLI:

```bash
stellar contract bindings typescript \
  --wasm target/wasm32-unknown-unknown/release/soroban_upgrade_manager.wasm \
  --output client/typescript-bindings \
  --contract-id <CONTRACT_ID> \
  --network testnet
```

Replace `<CONTRACT_ID>` with the deployed contract address. The `--wasm` flag points to the optimised WASM artifact produced by `cargo build --release --target wasm32-unknown-unknown`.

If you do not yet have a deployed contract, build and deploy first:

```bash
# Build
cargo build --release --target wasm32-unknown-unknown

# Deploy to testnet (requires Stellar CLI and a funded account)
stellar contract deploy \
  --wasm target/wasm32-unknown-unknown/release/soroban_upgrade_manager.wasm \
  --source <ACCOUNT_SECRET_KEY> \
  --network testnet
```

---

## Usage example

```typescript
import { Keypair } from "@stellar/stellar-sdk";
import { UpgradeManagerClient } from "./dist/index.js";

// Configure the client
const client = new UpgradeManagerClient({
  contractId: process.env.CONTRACT_ID!,
  rpcUrl: process.env.RPC_URL,           // optional; defaults to testnet
  networkPassphrase: process.env.NETWORK_PASSPHRASE, // optional; defaults to testnet
});

// Load a signer keypair from an environment variable
const keypair = Keypair.fromSecret(process.env.SECRET_KEY!);

// Propose a WASM upgrade
const proposalId = await client.proposeUpgrade(
  keypair,
  "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC", // target contract
  "aabbccdd...", // 32-byte WASM hash as a 64-character hex string
  "Upgrade to v2: adds batch-vote support"
);
console.log("Proposal ID:", proposalId);

// Vote in favour
await client.vote(keypair, proposalId, true);

// Read the proposal back (simulation only — no fee charged)
const proposal = await client.getProposal(proposalId);
console.log("Status:", proposal.status);
console.log("Yes votes:", proposal.yesVotes);

// Check how many ledgers remain before the proposal can be executed
const ledgersLeft = await client.timeUntilExecutable(proposalId);
console.log("Ledgers until executable:", ledgersLeft);

// After the timelock: finalize, then execute
await client.finalize(proposalId, keypair);
await client.execute(proposalId, keypair);
```

---

## Environment variables

| Variable             | Required | Description                                              |
|----------------------|----------|----------------------------------------------------------|
| `CONTRACT_ID`        | Yes      | Deployed upgrade manager contract address                |
| `SECRET_KEY`         | Yes      | Stellar secret key for the signing account               |
| `RPC_URL`            | No       | Soroban RPC endpoint (default: Stellar testnet)          |
| `NETWORK_PASSPHRASE` | No       | Network passphrase (default: testnet passphrase)         |

Never commit secret keys. Store them in a `.env` file (excluded from version control via `.gitignore`) or in a secrets manager.

---

## SDK version note

This package pins `@stellar/stellar-sdk` at **12.3.0**. That version introduced the `rpc` namespace used throughout the client (`rpc.Server`, `rpc.Api`, `rpc.assembleTransaction`). Upgrading the SDK may require updating those import paths if the API changes in a future major version.
