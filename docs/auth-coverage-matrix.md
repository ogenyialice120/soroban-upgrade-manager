# Auth Coverage Matrix

This document states, for every public entry point of the upgrade-manager, who
must authenticate (sign), which additional address check the contract applies,
and what each class of caller gets as a result. Every "should fail" case listed
here is backed by a test in `contracts/upgrade-manager/src/test.rs`, cited by
name.

The matrix is derived from the actual `require_auth` / address checks in
`contracts/upgrade-manager/src/lib.rs` and the functions they delegate to in
`contracts/upgrade-manager/src/governance.rs` — not from prose. If a source
file changes, this table must change with it.

---

## The two layers of auth

The contract enforces authorization at two distinct layers. Both must hold for
an admin-gated call to succeed:

1. **Host-level signature check (`Address::require_auth`).** The address passed
   as the `caller`/`proposer`/`voter`/`admin` argument must have signed the
   transaction. Without a valid signature the host rejects the call before the
   contract body runs — the failure is a host auth error, not one of the
   contract's `Error` codes.
2. **Contract-level address equality.** For admin-only functions
   (`cancel`, `update_config`, `transfer_admin`) the contract additionally
   compares the authenticated caller against the stored admin
   (`governance::require_admin`). A fully signed non-admin caller clears layer 1
   and fails layer 2 with `Unauthorized` (error code 2).

`finalize`, `execute`, and every getter perform **no** `require_auth` call at
all. They are deliberately callable by anyone, signed or unsigned: finalization
and execution are permissionless bookkeeping steps whose safety comes from the
governance vote and the timelock, and reads are harmless.

---

## Entry points and their auth rules

| Function | `require_auth` target | Additional check | Signature-free callable? |
|---|---|---|---|
| `initialize` | `admin` argument | one-time only (`AlreadyInitialized`) | No |
| `propose_upgrade` | `proposer` argument | none — any signer may propose | No |
| `vote` | `voter` argument | one vote per address (`AlreadyVoted`) | No |
| `delegate` | `caller` argument | no self/transitive delegation | No |
| `revoke_delegation` | `caller` argument | must be delegating (`NotDelegating`) | No |
| `cancel` | `caller` argument | `caller == admin` else `Unauthorized` | No |
| `update_config` | `caller` argument | `caller == admin` else `Unauthorized` | No |
| `transfer_admin` | `caller` argument | `caller == admin` else `Unauthorized` | No |
| `finalize` | none | voting window / status checks only | Yes |
| `execute` | none | Queued status + timelock checks only | Yes |
| `get_proposal` | none | none | Yes |
| `get_proposals` | none | none | Yes |
| `get_config` | none | none | Yes |
| `get_admin` | none | none | Yes |
| `time_until_executable` | none | none | Yes |

Notes:

- `initialize` is bootstrap-permissionless: any address that signs may install
  itself as admin, but only once (`AlreadyInitialized` on the second call). The
  signature requirement prevents an observer from front-running the deployer
  with their own admin.
- `propose_upgrade` and `vote` are signer-scoped, not role-scoped. The admin
  address can propose and vote like any other address; there is no admin-only
  or admin-excluded path.
- `execute` performs no manager-side `require_auth`, but the **target** contract
  must call `manager.require_auth()` inside its own `upgrade()` (see
  `docs/target-review-checklist.md`). That check succeeds because the manager is
  the calling contract in the invocation tree, and fails for any other caller.

---

## Outcome matrix: function × caller type

Cells show the expected result for each caller class. "Signed" means the caller
address authenticated; "unsigned" means no signature at all.

| Function | Admin (signed) | Proposer (signed) | Voter (signed) | Anyone (unsigned) |
|---|---|---|---|---|
| `initialize` | `Ok(())`, becomes admin | `Ok(())`, becomes admin (bootstrap is permissionless, once) | `Ok(())`, becomes admin | host auth error |
| `propose_upgrade` | `Ok(id)` | `Ok(id)` | `Ok(id)` | host auth error |
| `vote` | `Ok(())` | `Ok(())` | `Ok(())` | host auth error |
| `delegate` | `Ok(())` | `Ok(())` | `Ok(())` | host auth error |
| `revoke_delegation` | `Ok(())` / `NotDelegating` | `Ok(())` / `NotDelegating` | `Ok(())` / `NotDelegating` | host auth error |
| `cancel` | `Ok(())` | `Unauthorized` | `Unauthorized` | host auth error |
| `update_config` | `Ok(())` | `Unauthorized` | `Unauthorized` | host auth error |
| `transfer_admin` | `Ok(())`, admin moves | `Unauthorized` | `Unauthorized` | host auth error |
| `finalize` | `Ok(Queued)` or `Ok(Defeated)` | same | same | same — no auth needed |
| `execute` | `Ok(())` after timelock | same | same | same — no auth needed |
| `get_proposal` / `get_proposals` | `Ok(...)` | `Ok(...)` | `Ok(...)` | `Ok(...)` |
| `get_config` / `get_admin` | `Ok(...)` | `Ok(...)` | `Ok(...)` | `Ok(...)` |
| `time_until_executable` | `Ok(n)` | `Ok(n)` | `Ok(n)` | `Ok(n)` |

Failure cases inside otherwise-open entry points (unsigned callers included):
`finalize` returns `VotingStillActive`, `VotingClosed`, or `ProposalNotFound`;
`execute` returns `NotQueued` or `TimelockNotExpired`; `vote` returns
`ProposalNotFound`, `VotingClosed`, `VotingPeriodEnded`, `AlreadyVoted`, or
`HasDelegated`. These are state errors, not auth errors, and apply equally to
every caller class.

---

## Every "should fail" case and its test

The unsigned-caller cases run in a `Env::default()` environment **without**
`mock_all_auths()`, so the host-level auth rejection is exercised for real. The
signed-but-wrong-role cases run under mocked auths so that the contract-level
`Unauthorized` comparison is reached.

| Auth failure case | Expected failure | Test |
|---|---|---|
| `initialize` with unsigned `admin` | host auth error | `test_auth_initialize_without_auth_fails` |
| `propose_upgrade` with unsigned `proposer` | host auth error | `test_auth_propose_without_auth_fails` |
| `vote` with unsigned `voter` | host auth error | `test_auth_vote_without_auth_fails` |
| `delegate` with unsigned `caller` | host auth error | `test_auth_delegate_without_auth_fails` |
| `revoke_delegation` with unsigned `caller` | host auth error | `test_auth_revoke_delegation_without_auth_fails` |
| `cancel` with unsigned `caller` | host auth error | `test_auth_cancel_without_auth_fails` |
| `cancel` with signed non-admin caller | `Unauthorized` | `test_auth_cancel_non_admin_fails`, `test_cancel_by_non_admin_fails` |
| `update_config` with unsigned `caller` | host auth error | `test_auth_update_config_without_auth_fails` |
| `update_config` with signed non-admin caller | `Unauthorized` | `test_auth_update_config_non_admin_fails` |
| `transfer_admin` with unsigned `caller` | host auth error | `test_auth_transfer_admin_without_auth_fails` |
| `transfer_admin` with signed non-admin caller | `Unauthorized` | `test_auth_transfer_admin_non_admin_fails` |
| `initialize` called a second time | `AlreadyInitialized` | `test_initialize_twice_fails` |

The no-auth-required cases are proven positively, in environments **without**
`mock_all_auths()`, with contract state seeded through the crate's internal
`governance` helpers so that setup itself performs no authenticated call:

| Open entry point | Expected unsigned result | Test |
|---|---|---|
| `finalize` | `Ok(Queued)` after the voting window | `test_auth_finalize_without_auth_succeeds` |
| `execute` | `Ok(())`; proposal becomes `Executed`; target's `manager.require_auth()` still satisfied via the invocation tree | `test_auth_execute_without_auth_succeeds` |
| `get_admin`, `get_config`, `get_proposals` | `Ok(...)` values returned | `test_auth_read_only_getters_without_auth_succeed` |
| `get_proposal`, `time_until_executable` | contract body executes without auth; unknown IDs return `ProposalNotFound` | `test_auth_read_only_getters_without_auth_succeed` |
| `propose_upgrade` / `vote` by the admin address | `Ok(id)` / `Ok(())` — signer-scoped, not role-scoped | `test_auth_admin_as_proposer_and_voter_succeeds` |

Related coverage that pins the same model from other angles:

- `test_real_example_target_upgrade_rejects_non_manager` — the target-side
  `manager.require_auth()` check rejects anyone but the manager.
- `test_double_execute_fails` — a second `execute` returns `NotQueued`; state,
  not auth, is what makes execution one-shot.
- `test_execute_fails_on_active_proposal` — the admin cannot execute upgrades
  without a passing vote; `execute` gates on Queued status.
- `docs/claims-audit.md` row 44 summarizes the auth claims; this file is the
  exhaustive per-function view.

---

## Keeping this matrix honest

- Every test named above must exist as `fn <name>` in
  `contracts/upgrade-manager/src/test.rs`. `scripts/check_claims.sh` enforces
  this contract for `docs/claims-audit.md`; when adding or renaming auth tests,
  update both that audit and this matrix.
- A new public entry point must appear in all three tables above, with a test
  for each row whose expected result is a failure.
