# Python Example — Soroban Upgrade Manager Client

A minimal Python script that demonstrates how to interact with the Soroban
Upgrade Manager contract from an off-chain client. It submits a
`propose_upgrade` transaction and then a `vote` (approve) transaction using
the [Stellar Python SDK](https://stellar-sdk.readthedocs.io/).

## Prerequisites

- Python 3.9 or later
- pip

## Installation

```bash
pip install -r requirements.txt
```

## Environment variables

| Variable             | Required | Description                                                        | Example                                      |
|----------------------|----------|--------------------------------------------------------------------|----------------------------------------------|
| `CONTRACT_ID`        | ✅        | Upgrade manager contract address (C…)                              | `CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA` |
| `PROPOSER_SECRET`    | ✅        | Secret key of the account submitting the proposal                  | `SCZANGBA…`                                  |
| `VOTER_SECRET`       | ✅        | Secret key of the account casting the vote                         | `SDZANGBA…`                                  |
| `TARGET_CONTRACT_ID` | ✅        | Address of the contract being upgraded                             | `CBBBBBBB…`                                  |
| `NEW_WASM_HASH`      | ✅        | Hex-encoded SHA-256 hash of the new WASM to install                | `a1b2c3d4…` (64 hex chars)                   |
| `RPC_URL`            | ❌        | Soroban RPC endpoint (default: `https://soroban-testnet.stellar.org`) | `https://soroban-testnet.stellar.org`       |
| `NETWORK_PASSPHRASE` | ❌        | Network passphrase (default: `Test SDF Network ; September 2015`)  | `Test SDF Network ; September 2015`          |
| `DESCRIPTION`        | ❌        | Human-readable proposal description (default: `Upgrade via Python client`) | `My upgrade proposal`               |
| `PROPOSAL_ID`        | ❌        | Proposal ID to vote on (default: `0`)                              | `0`                                          |

## Usage

Export the required environment variables and run the script:

```bash
export CONTRACT_ID="CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
export PROPOSER_SECRET="SCZANGBA..."
export VOTER_SECRET="SDZANGBA..."
export TARGET_CONTRACT_ID="CBBBBBBB..."
export NEW_WASM_HASH="a1b2c3d4e5f6..."   # 64 hex characters

python propose_and_vote.py
```

Optional overrides:

```bash
export RPC_URL="https://soroban-testnet.stellar.org"
export NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
export DESCRIPTION="My upgrade proposal"
export PROPOSAL_ID="0"
```

## What the script does

1. **Load keypairs** — reads `PROPOSER_SECRET` and `VOTER_SECRET`, derives
   the public addresses, and prints them (never the keys themselves).
2. **propose_upgrade** — builds a Soroban transaction invoking
   `propose_upgrade(proposer, target_contract_id, new_wasm_hash, description)`,
   simulates it via the RPC to get the resource footprint, signs with the
   proposer key, and submits it. Polls until the transaction is confirmed and
   prints the status and result XDR.
3. **vote** — builds a second transaction invoking
   `vote(voter, proposal_id, approve=true)`, simulates, signs with the voter
   key, submits, and polls for confirmation. Prints the status and result XDR.

Both steps exit with code 1 and a descriptive error message if anything goes
wrong (missing env var, bad secret key, simulation failure, submission error,
or timeout waiting for confirmation).

## Notes

- This script targets the **Stellar testnet**. To use mainnet, set
  `RPC_URL` and `NETWORK_PASSPHRASE` to the appropriate mainnet values.
- A single vote is unlikely to reach quorum by itself. Run the script with
  additional voter accounts (adjusting `VOTER_SECRET` and `PROPOSAL_ID`) or
  integrate it into a larger voting workflow.
- For the full governance lifecycle (finalize, execute), see
  [`docs/walkthrough.md`](../../docs/walkthrough.md).
