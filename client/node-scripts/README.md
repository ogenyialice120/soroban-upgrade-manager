# Node.js client scripts

Small Node.js helpers for calling the upgrade-manager contract from
JavaScript. Read-only queries run through `server.simulateTransaction`, so no
key is needed and nothing is submitted to the network.

## Setup

```bash
cd client/node-scripts
npm install
```

Requires Node 18+ and a reachable Soroban RPC endpoint (testnet by default).

## Environment variables

| Variable | Used by | Meaning |
|---|---|---|
| `CONTRACT_ID` (or `SOROBAN_CONTRACT_ID`) | all scripts | Upgrade-manager contract ID (`C...`). May also be passed as an argument. |
| `PROPOSAL_ID` | all scripts | Proposal ID; may also be passed as the first numeric argument. |
| `RPC_URL` (or `SOROBAN_RPC_URL`) | all scripts | Soroban RPC URL. Defaults to testnet `https://soroban-testnet.stellar.org:443`. |
| `NETWORK_PASSPHRASE` | all scripts | Network passphrase; defaults to Testnet. |

## get_proposal.js — read a proposal

```bash
CONTRACT_ID=CB... PROPOSAL_ID=0 node get_proposal.js
# or: node get_proposal.js CB... 0
```

Simulates `get_proposal` and prints every proposal field: id, status, title,
description, target, wasm/metadata hashes, proposer, ledger timestamps
(`created_at`, `voting_ends_at`, `executable_at`), vote counts (`yes_votes`,
`no_votes`), and the four config snapshot fields. A missing proposal prints a
`ProposalNotFound` message and exits non-zero.

## Shared modules

- `common.js` — env/argument parsing, RPC server construction, read-only
  simulation helper, `u64` ScVal conversion.
- `errors.js` — contract error code table and decoder used for clear
  messages; maps the numeric codes declared in
  `contracts/upgrade-manager/src/types.rs`.
