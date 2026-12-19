# Node.js client scripts

Small, self-contained scripts showing how to operate a deployed
`soroban-upgrade-manager` contract from TypeScript-compatible modern
JavaScript (CommonJS) using `@stellar/stellar-sdk`.

## Setup

```bash
cd client/node-scripts
npm install
```

## `update_config.js` — change governance parameters as admin

Calls the manager's admin-only `update_config(caller, voting_period,
timelock_delay, quorum, approval_threshold_pct)` entry point, signing with the
admin key. The contract requires the admin address to both sign and equal the
stored admin (`governance::require_admin`); the script derives the `caller`
argument from the signing key so both conditions hold.

```bash
export SOROBAN_ADMIN_SECRET="S<admin secret key>"

node update_config.js <CONTRACT_ID> 100 17280 3 51 \
  --network testnet
```

Parameters, in order: contract ID, voting period (ledgers, ≥ 1), timelock delay
(ledgers, ≥ 1), quorum (votes, ≥ 1), approval threshold (percent, 1–100).

Options:

- `--network testnet|futurenet|mainnet` — picks RPC URL and passphrase
  (default `testnet`).
- `--rpc-url URL --passphrase TEXT` — fully custom network (e.g. a local
  standalone node).
- `--yes` — skip the interactive confirmation prompt (CI).

Behaviour:

1. Validates every parameter locally against the same bounds the contract
   enforces in `validate_config`, so mistakes like a zero quorum or a 101 %
   threshold fail before any network call.
2. Simulates the invocation and decodes contract error codes
   (`InvalidThreshold`, `InvalidQuorum`, `Unauthorized`, …) before submitting.
3. Prints a summary and asks for confirmation.
4. Signs with the admin key, submits, and waits until the transaction reports
   success or failure.

The secret key is read from `SOROBAN_ADMIN_SECRET` (or `ADMIN_SECRET_KEY`) and
is never accepted as a command-line argument, so it does not land in shell
history. Errors are decoded using the contract's `Error` enum codes from
`contracts/upgrade-manager/src/types.rs`, matching the table in
`docs/error-troubleshooting.md`.
