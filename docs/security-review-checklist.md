# Security Review Checklist for Contributors

Use this checklist when reviewing or submitting a pull request that changes
contract source files (`governance.rs`, `timelock.rs`, `lib.rs`, `types.rs`).
It takes roughly 5–10 minutes to complete per PR.

This checklist does not replace a formal audit, but it catches the most common
security mistakes in Soroban contract code before they reach code review.

---

## How to use

Go through each item below before marking your PR ready for review. Check the
box if the item is satisfied or not applicable. Leave a comment explaining any
item you believe is not applicable rather than silently skipping it.

---

## 1. Authentication on all state-changing functions

- [ ] Every function that modifies contract storage calls `require_auth()` on
  the appropriate caller before reading or writing state.
  - Admin-only functions (`cancel`, `update_config`, `transfer_admin`) use
    `require_admin(env, caller)` from `governance.rs`, which calls
    `caller.require_auth()` and verifies `caller == stored_admin`.
  - User-facing functions (`propose_upgrade`, `vote`) call
    `proposer.require_auth()` or `voter.require_auth()` respectively.
- [ ] No new function bypasses auth by assuming the caller has already been
  verified in a calling function. Each function is responsible for its own
  auth check.
- [ ] Auth checks happen **before** any state reads or writes, not after.
  (If auth fails, the function should revert before touching storage.)

**Reference tests:** `test_auth_initialize_without_auth_fails`,
`test_auth_propose_without_auth_fails`, `test_auth_vote_without_auth_fails`,
`test_auth_cancel_without_auth_fails`, `test_auth_update_config_without_auth_fails`,
`test_auth_transfer_admin_without_auth_fails`, `test_auth_cancel_non_admin_fails`,
`test_auth_update_config_non_admin_fails`, `test_auth_transfer_admin_non_admin_fails`

---

## 2. Checks-effects-interactions for cross-contract calls

- [ ] Any function that calls `env.invoke_contract` (currently only `execute`
  via `invoke_upgrade`) writes all state changes to storage **before** making
  the cross-contract call, not after.
  - The pattern is: validate → update state → save state → call external.
  - `execute` currently sets `proposal.status = Executed` and calls
    `save_proposal` before calling `invoke_upgrade`. New code must preserve
    this ordering.
- [ ] If the cross-contract call fails (panics or returns an error), the
  transaction revert will undo all storage writes in the same transaction.
  Verify that this rollback leaves the contract in a consistent state.
- [ ] No new cross-contract call is added in a position where a re-entrant
  call back into the upgrade-manager could observe inconsistent state (e.g.
  a proposal marked `Executed` before the call, allowing no double-execute,
  is correct; a proposal still marked `Queued` during the call would allow
  re-entrancy).

**Reference test:** `test_failed_upgrade_leaves_proposal_queued`

---

## 3. Integer overflow protection

- [ ] All arithmetic on `u32` or `u64` values (ledger sequence numbers, vote
  counts, proposal IDs, percentages) uses checked arithmetic (`checked_add`,
  `checked_mul`, `checked_div`, `checked_sub`) or Rust's `saturating_*`
  methods where appropriate. Plain `+`, `-`, `*` are not acceptable for
  values that could overflow.
- [ ] The `Overflow` error (code 15) is returned on checked arithmetic failure
  rather than panicking or silently wrapping.
- [ ] New storage key indices or counters that increment over time use
  `checked_add` (see `next_proposal_id` in `governance.rs`).

**Reference:** `next_proposal_id`, `cast_vote` and `finalize_voting` in
`governance.rs` all use `checked_add`; the `Overflow` error is in `types.rs`.

---

## 4. TTL extension on all storage writes

- [ ] Every `save_*` function (`save_config`, `save_admin`, `save_proposal`,
  `record_vote`) calls `extend_ttl` with the appropriate bump constant after
  writing to storage.
- [ ] Every `load_*` function that reads persistent storage calls `extend_ttl`
  on the entry it reads (see `load_proposal` in `governance.rs`).
- [ ] New persistent storage keys added in this PR have corresponding TTL
  bumps in both their write and read paths.
- [ ] The bump constants `INSTANCE_TTL_BUMP` and `PERSISTENT_TTL_BUMP` from
  `types.rs` are used consistently; new code does not introduce ad-hoc TTL
  values.

**Why this matters:** Soroban ledger entries are archived when their TTL
expires. A proposal or vote entry that is archived before the governance flow
completes will cause `NotFound` errors and can lock the contract into an
unrecoverable state.

---

## 5. No front-running vectors

- [ ] The `initialize` function calls `admin.require_auth()` before the
  `AlreadyInitialized` check. Any new one-time setup function must follow the
  same pattern so an observer cannot front-run deployment.
- [ ] Any new function that creates a resource keyed by a user-controlled value
  (e.g. address, proposal ID) verifies the caller owns that resource before
  creating or modifying it.
- [ ] The example-target's `__constructor` stores the manager atomically at
  deploy time. If the PR changes the target contract, verify that the manager
  address is still set atomically and cannot be replaced after deployment.

**Reference test:** `test_auth_initialize_without_auth_fails`

---

## 6. No new storage key collisions

- [ ] Any new `DataKey` variant added to `types.rs` is distinct from all
  existing variants: `Config`, `Admin`, `Proposal(u32)`, `Vote(u32, Address)`,
  `LastProposalLedger(Address)`, `Delegate(Address)`.
- [ ] New keys that share a structure with an existing key (e.g. two keys that
  are both `(u32, Address)` tuples) are wrapped in distinct enum variants so
  they cannot be confused.
- [ ] The serialized form of the new key does not collide with any existing key
  when both are written to the same storage tier (instance vs. persistent).

---

## 7. Proposal state machine correctness

- [ ] Any code that changes `proposal.status` follows the allowed transitions:
  - `Active` → `Queued` (via `finalize`, quorum and threshold met)
  - `Active` → `Defeated` (via `finalize`, quorum or threshold not met)
  - `Active` → `Cancelled` (via `cancel`, admin only)
  - `Queued` → `Executed` (via `execute`, after timelock)
  - `Queued` → `Cancelled` (via `cancel`, admin only)
  - All other transitions are invalid.
- [ ] No code path allows `execute` to run on a proposal that is not `Queued`
  (enforced by `assert_timelock_passed` in `timelock.rs`).
- [ ] No code path allows `cancel` to run on a proposal that is `Executed`,
  `Cancelled`, or `Defeated` (returns `ProposalFinalized`, code 13).

**Reference tests:** `test_double_execute_fails`, `test_cancel_executed_proposal_fails`,
`test_cancel_defeated_proposal_fails`, `test_cancel_already_cancelled_fails`

---

## 8. Config snapshot isolation

- [ ] Any new governance parameter added to `Config` also has a corresponding
  `snap_*` field added to `Proposal` and is copied from `Config` into the
  proposal inside `create_proposal`.
- [ ] The new parameter is read from the proposal's snapshot (not from the live
  config) in every function that uses it after proposal creation.
- [ ] `update_config` does not retroactively affect in-flight proposals (verify
  this with a test modelled on `test_config_snapshot_isolation`).

---

## 9. New tests required

- [ ] Every new code path introduced in this PR has a corresponding test in
  `src/test.rs` that exercises both the success path and the relevant failure
  paths.
- [ ] Auth-failure tests use `Env::default()` (no `mock_all_auths()`) so they
  actually verify that `require_auth()` fails when no auth is provided.
- [ ] The new test names are added to `docs/claims-audit.md` if they verify
  a documented behavioral claim, and `bash scripts/check_claims.sh` passes.

---

## See also

- [docs/threat-model.md](threat-model.md) — full adversary analysis
- [docs/trust-assumptions.md](trust-assumptions.md) — sybil resistance and voting model
- [docs/admin-compromise-runbook.md](admin-compromise-runbook.md) — admin key response
- [CONTRIBUTING.md](../CONTRIBUTING.md) — PR guidelines and changelog requirement
- [SECURITY.md](../SECURITY.md) — vulnerability reporting and scope
- [contracts/upgrade-manager/src/governance.rs](../contracts/upgrade-manager/src/governance.rs)
- [contracts/upgrade-manager/src/types.rs](../contracts/upgrade-manager/src/types.rs)
