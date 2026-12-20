# Client Examples

This directory contains example clients for interacting with the Soroban Upgrade Manager contract.

---

## Table of Contents

- [Directory Layout](#directory-layout)
- [Common Prerequisites](#common-prerequisites)
- [Environment Variables](#environment-variables)
- [Node.js Scripts](#nodejs-scripts)
  - finalize.js — Finalize a proposal
  - execute.js — Execute a queued upgrade
- [Planned Examples](#planned-examples)
- [Error Codes](#error-codes)
- [Further Reading](#further-reading)

---

## Directory Layout

```
client/
├── README.md                # This file
└── node-scripts/
    ├── finalize.js          # Finalize a governance proposal
    └── execute.js           # Execute a queued upgrade after the timelock
```

---

## Common Prerequisites

- **Node.js** 18+ and **npm**
- **Stellar SDK** for JavaScript: `npm install @stellar/stellar-sdk`
- A funded Stellar testnet account (secret key)
- A deployed upgrade-manager contract ID

---

## Environment Variables

| Variable | Required by | Description |
|----------|-------------|-------------|
| `RPC_URL` | all scripts | Soroban RPC endpoint. Defaults to `https://soroban-testnet.stellar.org` |
| `NETWORK_PASSPHRASE` | all scripts | Network passphrase. Defaults to `Test SDF Network ; September 2015` |
| `CONTRACT_ID` | all scripts | Bech32m contract address of the deployed upgrade manager |
| `SECRET_KEY` | finalize.js, execute.js | Stellar secret key (`S…`) used to sign and pay fees |
| `PROPOSAL_ID` | all scripts | Numeric proposal ID to operate on |

You can export them in your shell before running a script, as shown in each
example below.

---

## Node.js Scripts

### `finalize.js` — Finalize a proposal

**Purpose:** Closes voting on an Active proposal after the voting period has
ended. Returns the finalization result: `Queued` (vote passed) or
`Defeated` (vote failed).

**Language:** JavaScript (Node.js)

**Prerequisites:** Node.js 18+, `@stellar/stellar-sdk`

**How to run:**

```bash
cd client/node-scripts
npm install @stellar/stellar-sdk
export CONTRACT_ID=C...
export SECRET_KEY=S...
export PROPOSAL_ID=0
node finalize.js
```

`finalize` does not require the caller to hold any special role — anyone can
finalize a proposal once the voting period ends. A signer is still needed to
pay transaction fees.

**Errors you may see:**

| Error code | Name | Meaning |
|------------|------|---------|
| 17 | `VotingStillActive` | The voting period has not ended yet. Wait and retry. |
| 4 | `VotingClosed` | The proposal is no longer Active (already finalized or cancelled). |
| 3 | `ProposalNotFound` | The `PROPOSAL_ID` does not exist. |

---

### `execute.js` — Execute a queued upgrade

**Purpose:** Executes an upgrade proposal after the timelock has expired.
Before calling `execute`, the script first calls `time_until_executable` and
prints how many ledgers remain. If the timelock has not expired, it exits with
a clear message.

**Language:** JavaScript (Node.js)

**Prerequisites:** Node.js 18+, `@stellar/stellar-sdk`

**How to run:**

```bash
cd client/node-scripts
npm install @stellar/stellar-sdk
export CONTRACT_ID=C...
export SECRET_KEY=S...
export PROPOSAL_ID=0
node execute.js
```

**Errors you may see:**

| Error code | Name | Meaning |
|------------|------|---------|
| 7 | `TimelockNotExpired` | The timelock has not elapsed yet. `time_until_executable` will tell you how many ledgers remain. |
| 6 | `NotQueued` | The proposal is not in the Queued state. It may have been cancelled or already executed. |
| 3 | `ProposalNotFound` | The `PROPOSAL_ID` does not exist. |

---

## Planned Examples

The following client examples are planned for this directory but have not been
added yet. This README will gain a section per example as each lands:

- **TypeScript bindings** — generated from the contract ABI with the Stellar
  SDK contract client generator. See the
  [Stellar documentation](https://developers.stellar.org/docs/build/guides/js-sdk/stellar-contract-client)
  for details.
- **Python scripts** — equivalent lifecycle scripts using the Stellar Python SDK.
- **HTML dashboard** — a static page for browsing proposals and vote counts.
- **Error decoder** — a shared module mapping contract error codes to messages.

---

## Error Codes

The upgrade manager contract returns numeric error codes. The full list, with
triggers and fixes for every code, is in the
[Error Codes section](../README.md) of the repository root `README.md`. The most
common codes you will encounter in client scripts are:

| Code | Name | Trigger |
|------|------|---------|
| 3 | `ProposalNotFound` | Unknown proposal ID |
| 4 | `VotingClosed` | Proposal is not Active |
| 6 | `NotQueued` | Proposal is not Queued |
| 7 | `TimelockNotExpired` | Timelock has not elapsed |
| 17 | `VotingStillActive` | Voting period has not ended |

For the complete error reference, see the Error Codes section in the
repository root [`README.md`](../README.md).

---

## Further Reading

- [`README.md`](../README.md) — full contract API table, error codes, and the
  verified testnet run.
- [`docs/walkthrough.md`](../docs/walkthrough.md) — end-to-end walkthrough of
  the governance lifecycle (`propose_upgrade` → `vote` → `finalize` →
  `execute`), including the contract function details each script above calls.
- [`docs/claims-audit.md`](../docs/claims-audit.md) — mapping of every
  documented contract claim to the test that verifies it.
