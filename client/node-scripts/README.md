# Soroban Upgrade Manager — Node.js Client Scripts

Read-only Node.js scripts for inspecting the Soroban Upgrade Manager contract. These scripts call contract methods via simulation and never submit transactions to the network.

## Prerequisites

- Node.js 18 or later
- npm

## Installation

```sh
npm install
```

## Environment Variables

| Variable             | Required | Default                                    | Description                              |
|----------------------|----------|--------------------------------------------|------------------------------------------|
| `CONTRACT_ID`        | Yes      | —                                          | Upgrade Manager contract address (`C…`)  |
| `RPC_URL`            | No       | `https://soroban-testnet.stellar.org`      | Soroban RPC endpoint                     |
| `NETWORK_PASSPHRASE` | No       | `Test SDF Network ; September 2015`        | Network passphrase                       |

## Usage

```sh
CONTRACT_ID=C... node list_proposals.js
```

Or via the npm script:

```sh
CONTRACT_ID=C... npm run list-proposals
```

To target a different network, set all three variables:

```sh
RPC_URL=https://horizon-mainnet.stellar.org \
NETWORK_PASSPHRASE="Public Global Stellar Network ; September 2015" \
CONTRACT_ID=C... \
  node list_proposals.js
```

## Output Format

The script prints a header line with the contract address and RPC URL, followed by a table:

```
ID   Status     Yes   No    Target               Description
---- ---------- ----- ----- -------------------- ----------------------------------------
0    Active     3     1     CABC…XYZ             Upgrade to v2.0…
1    Approved   5     0     CABC…XYZ             Patch security fix…
```

| Column      | Description                                           |
|-------------|-------------------------------------------------------|
| ID          | Numeric proposal ID (starting from 0)                 |
| Status      | Proposal status (e.g. `Active`, `Approved`, `Rejected`) |
| Yes         | Yes vote count                                        |
| No          | No vote count                                         |
| Target      | Contract address being upgraded (truncated to 20 chars) |
| Description | Proposal description (truncated to 40 chars)          |

A `(no proposals found)` message is printed if the contract has no proposals yet. Otherwise, a total count is shown at the end.

## Read-Only Guarantee

This script uses `simulateTransaction` exclusively. No transaction is ever signed or submitted. The fee-source account (`GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN`) is used only to satisfy the transaction builder's account requirement; no funds are spent.
