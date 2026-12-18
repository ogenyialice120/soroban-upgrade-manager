# Node.js client scripts

Small Node.js helpers for calling the upgrade-manager contract from
JavaScript. Read-only helpers use `server.simulateTransaction`; `cancel.js`
is the write example and signs with the admin key.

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
| `ADMIN_SECRET_KEY` (or `STELLAR_SECRET_KEY`) | `cancel.js` | Admin secret key; the derived address is passed as `caller` and signs the transaction. |

## cancel.js — cancel a proposal

```bash
CONTRACT_ID=CB... PROPOSAL_ID=0 ADMIN_SECRET_KEY=S... node cancel.js
```

Builds a `cancel(caller, proposal_id)` transaction with the admin address as
`caller`, signs it with the admin key, submits it to the configured RPC
(testnet by default), and waits for the network result. Failures print the
decoded contract error with an actionable hint — for example `Unauthorized`
when the signer is not the stored admin, or `ProposalFinalized` when the
proposal is already Executed, Cancelled, or Defeated.

## Shared modules

- `common.js` — env/argument parsing, RPC server construction, read-only
  simulation helper, `u64` ScVal conversion.
- `errors.js` — contract error code table and decoder used for clear
  messages; maps the numeric codes declared in
  `contracts/upgrade-manager/src/types.rs`.
