# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in `soroban-upgrade-manager`, please
report it privately rather than opening a public GitHub issue.

**Do NOT open a public issue for security vulnerabilities.**

### How to report

1. Go to the [Security tab](https://github.com/ogenyialice120/soroban-upgrade-manager/security) of this repository.
2. Click **"Report a vulnerability"** to use GitHub's private vulnerability reporting.
3. Include a clear description of the vulnerability, the steps to reproduce it,
   and the potential impact.

Alternatively, you may email the maintainers directly if GitHub's private
reporting is unavailable.

### What to include

- A description of the vulnerability and its potential impact.
- Steps to reproduce (code snippet, CLI commands, or transaction details).
- The contract version or commit hash where you found the issue.
- Any suggested mitigations or fixes.

### Response timeline

We will acknowledge your report within 72 hours and provide an initial
assessment within 7 days. We will keep you informed of progress toward a fix
and coordinate a disclosure timeline with you.

---

## Before reporting

Check whether the issue is already documented as a known limitation in
[README.md — Security Model & Limitations](README.md#-security-model--limitations).
Known limitations are design choices, not vulnerabilities. Reporting a known
limitation as a vulnerability will not result in a fix, and it consumes
response capacity that could go toward genuine bugs.

The documented known limitations are listed under "Examples of invalid reports"
below.

---

## What is in scope

This policy covers the `soroban-upgrade-manager` smart contract and its
associated test suite and tooling, specifically:

- The governance logic in `contracts/upgrade-manager/src/governance.rs`
  (proposal creation, voting, finalization, cancellation).
- The timelock enforcement in `contracts/upgrade-manager/src/timelock.rs`.
- The public API in `contracts/upgrade-manager/src/lib.rs`.
- The type definitions and error codes in `contracts/upgrade-manager/src/types.rs`.
- The test suite in `contracts/upgrade-manager/src/test.rs`.

**Out of scope:**

- `contracts/example-target/` — this is a minimal demonstration contract, not
  intended for production use. Security issues in the example-target that do
  not affect the upgrade-manager contract are out of scope.
- Off-chain tooling (scripts, CI workflows) — these do not control on-chain
  state and are out of scope for the vulnerability reporting process.

---

## Examples of valid reports

The following are examples of real vulnerabilities that would be in scope:

- **Authorization bypass:** A function that should require admin authentication
  (`require_admin`) can be called by any address, allowing an attacker to
  cancel proposals, change config, or transfer admin without holding the key.
- **Integer overflow:** Arithmetic in ledger sequence calculations, vote counts,
  or proposal IDs wraps around and produces incorrect results (e.g. a vote
  count that underflows to a large number, satisfying quorum when it should not).
- **Reentrancy:** The `execute()` function calls `invoke_upgrade` on the target
  contract. If a crafted target can call back into the upgrade-manager during
  `invoke_upgrade` and transition a proposal to an unexpected state before the
  outer call completes, that is a reentrancy vulnerability.
- **Storage key collision:** Two different data types are stored under the same
  `DataKey`, allowing one value to be misread as another.
- **Proposal state machine bypass:** A proposal can be moved from one status to
  another through a path not intended by the lifecycle (e.g. executing a
  `Defeated` proposal, or voting on a `Cancelled` proposal).
- **Front-running `initialize`:** The contract can be initialized by an address
  other than the intended admin, claiming the admin role before the legitimate
  deployer can call `initialize`.

---

## Examples of invalid reports

The following are **known limitations** documented in
[README.md — Security Model & Limitations](README.md#-security-model--limitations).
They are design choices, not bugs:

- **Sybil resistance:** Voting is one-address-one-vote with no stake, token
  weight, or identity requirement. An attacker who creates many addresses can
  sway votes. This is acknowledged and documented. See
  [docs/trust-assumptions.md](docs/trust-assumptions.md) for a full analysis.
- **No proposal deposit:** Creating a proposal is free (beyond transaction
  fees). Spam via multiple addresses is possible. This is a known trade-off.
- **No proposal expiry:** Active proposals do not expire. This is a known
  limitation listed under "Possible Future Work".
- **Admin can cancel an approved proposal:** The admin can cancel a Queued
  proposal during the timelock window. This is a deliberate safety valve, not
  a vulnerability.
- **Powerful admin key:** The admin can cancel proposals, change config, and
  transfer ownership. The recommended mitigation (use a multisig or DAO) is
  documented in the README. The admin's inability to execute an upgrade without
  a passing vote is verified by `test_execute_fails_on_active_proposal`.
- **No WASM compatibility check:** The contract does not verify storage-layout
  compatibility between the old and new WASM. This is a known limitation.
- **Timelock starts at `finalize()`, not at proposal creation:** This is
  intentional. The timelock is a delay between approval and execution.

---

## Scope

This policy covers the `soroban-upgrade-manager` smart contract and its
associated test suite and tooling. The `example-target` contract is a minimal
demonstration contract and is not intended for production use.

## Disclaimer

**This contract is unaudited.** It has not undergone a formal security audit.
Use at your own risk. See the [Security Model & Limitations](README.md#-security-model--limitations)
section in the README for details.
