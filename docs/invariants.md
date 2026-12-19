# Contract Invariants

This document lists the invariants the Soroban Upgrade Manager contract must
 uphold. Each invariant is stated precisely, cross-referenced with the source
 code that enforces it, and paired with the test(s) in
 `contracts/upgrade-manager/src/test.rs` that fail if the invariant is violated.

Naming convention: every invariant has at least one dedicated
 `test_invariant_*` test that exercises the invariant end-to-end. Where an
 older test already pins part of the behavior, it is listed as well.

Source files referenced below:

- `governance.rs` — `contracts/upgrade-manager/src/governance.rs`
- `timelock.rs` — `contracts/upgrade-manager/src/timelock.rs`
- `lib.rs` — `contracts/upgrade-manager/src/lib.rs` (contract entry points)
- `types.rs` — `contracts/upgrade-manager/src/types.rs` (storage keys, TTL constants)

## Summary table

| ID | Invariant | Enforced by | Dedicated test |
|---|---|---|---|
| INV-1 | One vote per address per proposal | `governance.rs: cast_vote` (`AlreadyVoted` check, `has_voted` / `record_vote`) | `test_invariant_one_vote_per_address` |
| INV-2 | Admin cannot execute without a passing vote | `lib.rs: execute` + `timelock.rs: assert_timelock_passed` (`NotQueued`) | `test_invariant_admin_cannot_execute_without_vote` |
| INV-3 | Proposal IDs are sequential from 0 and never reused | `governance.rs: next_proposal_id` | `test_invariant_proposal_ids_sequential_nonrepeating` |
| INV-4 | Cancel only on Active/Queued proposals, admin only | `governance.rs: cancel_proposal` + `require_admin` | `test_invariant_cancel_only_active_or_queued` |
| INV-5 | Config snapshot is immutable for the life of a proposal | `governance.rs: create_proposal` (snapshot copy), `save_proposal` | `test_invariant_config_snapshot_immutable` |
| INV-6 | `executable_at` is 0 until the proposal is Queued | `governance.rs: create_proposal`, `finalize_voting` | `test_invariant_executable_at_zero_until_finalize` |
| INV-7 | Finalize only on Active proposals, only after voting ends | `governance.rs: finalize_voting` (`VotingClosed` / `VotingStillActive`) | `test_invariant_finalize_only_active_after_voting` |
| INV-8 | Votes only on Active proposals during the voting window | `governance.rs: cast_vote` (`VotingClosed` / `VotingPeriodEnded`) | `test_invariant_vote_only_during_voting_window` |
| INV-9 | TTLs are extended on every write and read | `governance.rs: save_*` / `load_proposal` (`extend_ttl` calls) | `test_invariant_ttl_extended_on_every_read_and_write` |
| INV-10 | Timelock is measured from finalize, using the snapshot delay | `governance.rs: finalize_voting`, `timelock.rs` | `test_invariant_executable_at_zero_until_finalize` |
| INV-11 | A Queued proposal executes at most once | `lib.rs: execute` (status → Executed before the external call) | `test_double_execute_fails` |
| INV-12 | A failed upgrade leaves the proposal Queued | `lib.rs: execute` (checks-effects-interactions) | `test_failed_upgrade_leaves_proposal_queued` |
| INV-13 | Delegated voters cannot vote directly; delegation is not transitive | `governance.rs: delegate` / `cast_vote` (`HasDelegated`) | `test_delegated_voter_cannot_vote_directly` |
| INV-14 | Per-address proposal rate limit uses the snapshot interval semantics | `governance.rs: create_proposal` (`ProposalRateLimitExceeded`) | `test_rate_limit_blocks_immediate_second_proposal` |
| INV-15 | Admin actions require admin authentication | `governance.rs: require_admin` (`Unauthorized`) | `test_auth_cancel_non_admin_fails` |

## INV-1 — One vote per address per proposal

**Statement.** For any pair (proposal, voter address) at most one vote is
 recorded, and vote counts change by exactly that voter's weight (1 plus the
 number of addresses delegated to them) at most once.

**Enforcement.** `governance.rs: cast_vote` loads the proposal, then checks
 `has_voted(env, proposal_id, &voter)` (persistent `DataKey::Vote(proposal_id,
 voter)` entry) and returns `Error::AlreadyVoted` before any counter is
 touched. Only after the check does it add the weight and call
 `record_vote`, which writes the persistent vote marker.

**Violation scenario.** If the check were removed or reordered after the
 counter update, a voter could inflate `yes_votes` / `no_votes` by voting
 repeatedly and could flip a proposal's outcome after seeing other votes.

**Tests.**
- `test_invariant_one_vote_per_address` — a voter casting YES then NO gets
  `AlreadyVoted`, the tallies stay `yes_votes = 1, no_votes = 0`, and the same
  voter may still vote on a different proposal (the marker is per proposal).
- `test_double_vote_fails` — pre-existing coverage of the `AlreadyVoted` error.
- `test_delegate_vote_weight` — the recorded weight includes delegators, but
  is still applied exactly once.

## INV-2 — Admin cannot execute without a passing vote

**Statement.** `execute` is permissionless, but it can only fire for a
 proposal in the `Queued` state, and a proposal only reaches `Queued` through
 `finalize` after quorum and approval threshold were met. No address,
 including the admin, can trigger the upgrade for an `Active`, `Defeated`,
 `Cancelled`, or `Executed` proposal.

**Enforcement.** `lib.rs: execute` loads the proposal and immediately calls
 `timelock.rs: assert_timelock_passed`, which returns `Error::NotQueued`
 unless `proposal.status == ProposalStatus::Queued`. `execute` takes no caller
 argument, so there is no privileged path; `finalize_voting` in
 `governance.rs` is the only code that sets `Queued`, and only when
 `total_votes >= snap_quorum` and `yes_votes * 100 >= total_votes *
 snap_threshold_pct`.

**Violation scenario.** Dropping the status check would let the admin (or
 anyone) execute an upgrade that never passed a vote, defeating the entire
 governance layer.

**Tests.**
- `test_invariant_admin_cannot_execute_without_vote` — execute fails with
  `NotQueued` on an `Active` proposal both immediately and after the timelock
  delay has elapsed, and also fails on a `Defeated` proposal.
- `test_execute_fails_on_active_proposal`, `test_execute_fails_on_defeated_proposal`,
  `test_execute_fails_before_timelock` — pre-existing coverage.
- `test_finalize_defeated_without_quorum` — a vote that misses quorum can
  never become `Queued`, hence can never be executed.

## INV-3 — Proposal IDs are sequential from 0 and never reused

**Statement.** IDs are allocated as 0, 1, 2, ... in creation order across all
 proposers; no two proposals share an ID, and a failed proposal attempt does
 not consume an ID.

**Enforcement.** `governance.rs: next_proposal_id` reads the instance counter
 `DataKey::ProposalCount`, returns the current value as the new ID, and stores
 `current + 1` (with `checked_add` guarded by `Error::Overflow`). It is called
 by `create_proposal` only after all validations pass, so rejected proposals
 never increment the counter. `lib.rs: get_proposals` relies on this by
 iterating IDs `offset..count` directly.

**Violation scenario.** Reusing or skipping IDs would make `get_proposals`
 return wrong or missing proposals and break off-chain clients that address
 proposals by ID.

**Tests.**
- `test_invariant_proposal_ids_sequential_nonrepeating` — three different
  proposers receive 0, 1, 2; a rejected proposal (empty title) does not
  advance the counter; the next accepted proposal takes the expected next ID;
  and `get_proposals` returns the proposals in ascending ID order matching
  creation order.
- `test_many_proposals_sequential_ids`, `test_proposal_id_overflow` —
  pre-existing coverage of ordering and of the overflow guard.

## INV-4 — Cancel only on Active or Queued proposals, admin only

**Statement.** `cancel` transitions only `Active` or `Queued` proposals to
 `Cancelled`; terminal states (`Executed`, `Cancelled`, `Defeated`) are
 immutable, and only the stored admin (who must sign) can cancel.

**Enforcement.** `governance.rs: cancel_proposal` first calls `require_admin`
 (`caller.require_auth()` plus equality with the stored `DataKey::Admin`), then
 matches on `proposal.status` and returns `Error::ProposalFinalized` for every
 terminal state before any mutation. `save_proposal` persists the new status.

**Violation scenario.** Allowing cancel of an `Executed` proposal would let
 the admin rewrite history after an upgrade already happened; allowing
 non-admin cancel would let anyone suppress votes.

**Tests.**
- `test_invariant_cancel_only_active_or_queued` — cancel succeeds on `Active`
  and on `Queued`, and fails with `ProposalFinalized` on `Defeated`,
  `Cancelled`, and `Executed` proposals, with statuses unchanged after each
  failure.
- `test_cancel_by_admin`, `test_cancel_queued_proposal`,
  `test_cancel_by_non_admin_fails`, `test_cancel_already_cancelled_fails`,
  `test_cancel_defeated_proposal_fails`, `test_cancel_executed_proposal_fails`,
  `test_auth_cancel_without_auth_fails` — pre-existing coverage.

## INV-5 — Config snapshot is immutable per proposal

**Statement.** Every proposal copies `voting_period`, `timelock_delay`,
 `quorum`, and `approval_threshold_pct` from the live config at creation time,
 and those snapshot fields never change afterwards, nor does a later
 `update_config` change the outcome rules of an in-flight proposal.

**Enforcement.** `governance.rs: create_proposal` fills
 `snap_voting_period`, `snap_timelock_delay`, `snap_quorum`,
 `snap_threshold_pct` from the loaded config and computes `voting_ends_at`
 from the snapshot. `finalize_voting` and `cast_vote` read only the snapshot
 fields (never `load_config`), and `update_config` in `lib.rs` writes only
 `DataKey::Config`, never proposal entries.

**Violation scenario.** Reading the live config during voting or finalize
 would let the admin change quorum/threshold mid-flight and flip the result of
 a vote that already started.

**Tests.**
- `test_invariant_config_snapshot_immutable` — after `update_config` changes
  every parameter, the proposal's snapshot fields are unchanged, finalize is
  decided by the snapshot quorum (2 YES votes vs. snapshot quorum 3 and new
  quorum 1 → `Defeated`), and the queued `executable_at` uses the snapshot
  timelock delay, not the new one.
- `test_config_snapshot_isolation`,
  `test_update_config_does_not_affect_queued_executable_at` — pre-existing
  coverage.

## INV-6 — `executable_at` is 0 until the proposal is finalized

**Statement.** A proposal carries `executable_at = 0` from creation through
 the whole voting phase; the field is written exactly once, when finalize
 queues the proposal.

**Enforcement.** `governance.rs: create_proposal` initializes
 `executable_at: 0`. The only writer is `finalize_voting`, on the passing
 branch. Defeated, cancelled, and still-active proposals are never given an
 execution ledger, and `timelock.rs: ledgers_until_executable` reports 0 for
 any non-`Queued` proposal.

**Violation scenario.** Setting `executable_at` at creation time would start
 the timelock before the vote, shortening the mandatory delay by the voting
 period.

**Tests.**
- `test_invariant_executable_at_zero_until_finalize` — after creation and
  votes `executable_at == 0`; after a defeated finalize it is still 0; in a
  passing flow it becomes exactly `finalize_ledger + snap_timelock_delay`
  (also covering INV-10) and `time_until_executable` reports 0 while Active.
- `test_time_until_executable`, `test_time_until_executable_on_executed` —
  pre-existing coverage of the read helper.

## INV-7 — Finalize only on Active proposals, only after voting ends

**Statement.** `finalize` accepts a proposal only while it is `Active` and
 only when `ledger.sequence() > voting_ends_at`; every other state yields
 `VotingClosed` or `VotingStillActive` and leaves storage untouched.

**Enforcement.** `governance.rs: finalize_voting` checks
 `proposal.status != ProposalStatus::Active` first (`Error::VotingClosed`),
 then `current_ledger <= proposal.voting_ends_at`
 (`Error::VotingStillActive`), and only then computes the outcome.

**Violation scenario.** Finalizing early would cut the voting window short;
 finalizing twice or finalizing a cancelled proposal could resurrect a dead
 proposal as `Queued`.

**Tests.**
- `test_invariant_finalize_only_active_after_voting` — finalize fails with
  `VotingStillActive` before the window closes, fails with `VotingClosed` on
  `Cancelled` and `Defeated` proposals and on a proposal that is already
  `Queued`, and succeeds exactly once for the passing `Active` proposal.
- `test_finalize_before_voting_ends_fails`,
  `test_finalize_at_voting_ends_at_fails`,
  `test_finalize_at_voting_ends_at_plus_one_succeeds`,
  `test_finalize_already_queued_fails` — pre-existing boundary coverage.

## INV-8 — Votes are accepted only on Active proposals inside the voting window

**Statement.** `vote` records a tally only when the proposal is `Active` and
 `ledger.sequence() <= voting_ends_at`; the last accepted ledger is exactly
 `voting_ends_at`, and no counter changes on rejection.

**Enforcement.** `governance.rs: cast_vote` rejects delegated voters
 (`Error::HasDelegated`), non-`Active` proposals (`Error::VotingClosed`), and
 late votes (`Error::VotingPeriodEnded`) before touching `yes_votes` /
 `no_votes` or writing the vote marker.

**Violation scenario.** Accepting votes after the window would allow
 reacting to the final tally; accepting votes on terminal states would let a
 cancelled or executed proposal change its recorded counts.

**Tests.**
- `test_invariant_vote_only_during_voting_window` — a vote cast exactly at
  `voting_ends_at` is counted; one ledger later it fails with
  `VotingPeriodEnded` and the tallies are unchanged; a vote on a `Queued`
  proposal fails with `VotingClosed`.
- `test_vote_at_voting_ends_at_succeeds`,
  `test_vote_after_voting_period_ends_fails`,
  `test_vote_on_cancelled_returns_voting_closed`,
  `test_vote_on_unknown_proposal_fails` — pre-existing coverage.

## INV-9 — TTLs are extended on every write and read

**Statement.** Every contract path that writes or reads governance state
 extends the relevant storage TTL: instance storage by at least
 `INSTANCE_TTL_BUMP` and persistent proposal/vote/delegation/rate-limit
 entries by at least `PERSISTENT_TTL_BUMP`.

**Enforcement.** `governance.rs` calls `extend_ttl(INSTANCE_TTL_BUMP, ...)`
 in `save_config`, `save_admin`, `save_proposal`, and `next_proposal_id`, and
 `extend_ttl(PERSISTENT_TTL_BUMP, ...)` in `save_proposal`, `load_proposal`,
 `record_vote`, `save_delegation`, the delegation counters, and the
 `LastProposalLedger` write in `create_proposal`. `lib.rs: initialize` also
 bumps instance TTL.

**Violation scenario.** Missing bumps would let proposal, vote, or config
 entries expire while a long timelock (24h+) is still running, bricking the
 upgrade path.

**Tests.**
- `test_invariant_ttl_extended_on_every_read_and_write` — after initialize,
  proposal creation, a vote, and a delegation, the proposal, vote,
  delegation-count, and rate-limit keys all have persistent TTL ≥
  `PERSISTENT_TTL_BUMP` and instance TTL ≥ `INSTANCE_TTL_BUMP`; the
  read-only `get_proposal` / `get_config` calls keep the TTLs at or above the
  bumps.
- `test_ttl_extended_on_write_and_read`,
  `test_last_proposal_ledger_ttl_extended` — pre-existing coverage.

## INV-10 — Timelock delay runs from finalize using the snapshot delay

**Statement.** For a passing proposal, `executable_at = finalize_ledger +
 snap_timelock_delay`, and execution is allowed only from that ledger onward
 (inclusive).

**Enforcement.** `governance.rs: finalize_voting` computes `executable_at`
 from the current ledger plus `proposal.snap_timelock_delay`;
 `timelock.rs: assert_timelock_passed` rejects execution while
 `ledger.sequence() < executable_at` with `Error::TimelockNotExpired`, and
 `ledgers_until_executable` reports the remaining ledgers.

**Tests.**
- `test_invariant_executable_at_zero_until_finalize` (asserts the exact
  `finalize_ledger + snapshot delay` value).
- `test_execute_one_ledger_before_executable_at_fails`,
  `test_update_config_does_not_affect_queued_executable_at` — pre-existing
  coverage of the boundary and of the snapshot delay.

## INV-11 — A Queued proposal executes at most once

**Statement.** `execute` can succeed only once per proposal; afterwards the
 proposal is `Executed` and every retry fails.

**Enforcement.** `lib.rs: execute` sets `proposal.status = Executed` and
 persists it via `governance::save_proposal` before the cross-contract call,
 so the status flip commits atomically with the upgrade.

**Tests.** `test_double_execute_fails`.

## INV-12 — A failed upgrade leaves the proposal Queued

**Statement.** If the target's `upgrade()` invocation fails, the whole
 transaction reverts and the proposal remains `Queued` and retryable.

**Enforcement.** `lib.rs: execute` performs the external call last; Soroban
 reverts all storage changes when `governance.rs: invoke_upgrade` traps.

**Tests.** `test_failed_upgrade_leaves_proposal_queued`,
 `test_execute_with_error_returning_target`.

## INV-13 — Delegated voters cannot vote directly and delegation is not transitive

**Statement.** An address that has delegated cannot cast a direct vote
 (`Error::HasDelegated`), and a voter cannot delegate to an address that has
 itself delegated (`Error::HasDelegated` from `delegate`).

**Enforcement.** `governance.rs: cast_vote` checks `load_delegation` first;
 `governance.rs: delegate` rejects self-delegation and delegates-of-delegates
 before storing anything.

**Tests.** `test_delegated_voter_cannot_vote_directly`,
 `test_no_transitive_delegation`, `test_cannot_delegate_to_self`.

## INV-14 — Per-address proposal rate limit is enforced at creation

**Statement.** A proposer whose last accepted proposal is fewer than
 `proposal_min_interval` ledgers ago gets `Error::ProposalRateLimitExceeded`;
 rejected proposals do not open the window, and interval 0 disables the check.

**Enforcement.** `governance.rs: create_proposal` reads
 `DataKey::LastProposalLedger(proposer)` before allocating an ID and writes
 the marker only after the proposal is saved.

**Tests.** `test_rate_limit_blocks_immediate_second_proposal`,
 `test_rate_limit_failed_proposal_does_not_set_window`,
 `test_rate_limit_zero_disables_check`.

## INV-15 — Admin actions require the stored admin's signature

**Statement.** `cancel`, `update_config`, and `transfer_admin` succeed only
 when the caller both signs and equals the stored admin; initialization can
 happen only once and must be signed by the intended admin.

**Enforcement.** `governance.rs: require_admin` (`require_auth` + address
 equality), `lib.rs: initialize` (`admin.require_auth()` and the
 `AlreadyInitialized` guard on `DataKey::Config`).

**Tests.** `test_auth_cancel_non_admin_fails`,
 `test_auth_update_config_non_admin_fails`,
 `test_auth_transfer_admin_non_admin_fails`,
 `test_auth_cancel_without_auth_fails`, `test_initialize_twice_fails`.

## Maintenance

When adding a new invariant to the contract, add it to the summary table,
describe its enforcement location and violation scenario, and add a dedicated
`test_invariant_*` test to `contracts/upgrade-manager/src/test.rs`. The claims
audit (`docs/claims-audit.md`, validated by `scripts/check_claims.sh`) is the
companion document for README-level claims; this file is the contract-behavior
companion.
