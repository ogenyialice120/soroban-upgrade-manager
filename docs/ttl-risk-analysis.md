# TTL Expiry Risk Analysis

This document analyses which contract storage entries are at risk of archival
due to TTL expiry, and what impact archival would have on contract behaviour.

---

## Background: Stellar's TTL mechanism

Every persistent storage entry on Stellar has a Time To Live (TTL) measured in
ledgers. When an entry's TTL reaches zero the network moves it to an archival
state. An archived entry still exists but cannot be read by a contract call
until it is explicitly restored (via a `restoreFootprint` operation). From the
contract's perspective, an archived entry behaves exactly like an absent entry:
`env.storage().persistent().has(&key)` returns `false` and
`env.storage().persistent().get(&key)` returns `None`.

The upgrade-manager uses only `instance` and `persistent` storage, never
`temporary` storage.

---

## TTL constants (from `types.rs`)

```rust
/// ~30 days at 5 s/ledger
pub const INSTANCE_TTL_BUMP: u32 = 518_400;

/// ~150 days at 5 s/ledger
pub const PERSISTENT_TTL_BUMP: u32 = 2_592_000;
```

---

## Storage entries by `DataKey` variant

### 1. `DataKey::Config` (instance storage)

| Property | Value |
|----------|-------|
| Storage type | Instance |
| Written by | `save_config` |
| Read by | `load_config` |
| TTL bumped on write | Yes — `save_config` calls `extend_ttl(INSTANCE_TTL_BUMP, INSTANCE_TTL_BUMP)` |
| TTL bumped on read | Yes — every state-changing call that reads config also writes it, or bumps instance TTL explicitly |
| Risk | Very low |

Instance storage lives or dies with the contract instance. Every state-changing
call (initialize, propose, vote, finalize, execute, cancel, update_config,
transfer_admin) calls a `save_*` function that bumps instance TTL. The instance
is at risk only if the contract is completely idle for more than 30 days without
any call.

### 2. `DataKey::Admin` (instance storage)

Same lifecycle as `Config`. Bumped on every write to `save_admin`. Risk is
identical to `Config`.

### 3. `DataKey::ProposalCount` (instance storage)

Stored in instance storage. Bumped in `next_proposal_id` and implicitly by
`save_proposal`. Same lifecycle as `Config`.

### 4. `DataKey::Proposal(id)` (persistent storage)

| Property | Value |
|----------|-------|
| Storage type | Persistent |
| Written by | `save_proposal` |
| Read by | `load_proposal` |
| TTL bumped on write | Yes — `save_proposal` calls `extend_ttl(PERSISTENT_TTL_BUMP, PERSISTENT_TTL_BUMP)` |
| TTL bumped on read | Yes — `load_proposal` calls `extend_ttl(PERSISTENT_TTL_BUMP, PERSISTENT_TTL_BUMP)` after every successful read |
| Risk | Low |

A proposal is bumped whenever it is created, voted on, finalized, cancelled, or
executed. The `get_proposal` query also bumps the TTL. If a proposal is Active
but no vote is cast and no query is made for 150 days, the entry could be
archived. In practice this is a governance inactivity scenario — a proposal
nobody touches for five months. If archived, the proposal cannot be finalized
or executed until a `restoreFootprint` operation is submitted on-chain.

**Impact of archival:** `load_proposal` returns `Error::ProposalNotFound`. The
proposal is not lost (archival is reversible) but it cannot be acted on until
restored.

### 5. `DataKey::Vote(proposal_id, voter)` (persistent storage)

| Property | Value |
|----------|-------|
| Storage type | Persistent |
| Written by | `record_vote` |
| Read by | `has_voted` (existence check only) |
| TTL bumped on write | Yes — `record_vote` calls `extend_ttl(PERSISTENT_TTL_BUMP, PERSISTENT_TTL_BUMP)` |
| TTL bumped on read | **No** — `has_voted` calls `env.storage().persistent().has(&key)`, which does NOT extend TTL |
| Risk | **Elevated — see analysis below** |

#### Risk: double voting via Vote entry archival

A Vote entry is written exactly once per (proposal_id, voter) pair and is never
updated. After `record_vote` writes it, the TTL clock starts at
`PERSISTENT_TTL_BUMP = 2_592_000` ledgers (~150 days). Every subsequent call to
`has_voted` only checks existence with `.has()`; it does not call `extend_ttl`.

If no other operation touches the Vote entry for 150 days, the entry is
archived. The next call to `has_voted` returns `false` — as if the voter had
never voted.

This means a voter could cast a second vote on the same proposal after their
original Vote entry has been archived, effectively voting twice. The sequence
is:

1. Voter casts YES vote at ledger L. `Vote(proposal_id, voter)` is written with
   TTL ≈ 150 days.
2. 150+ days pass with no call that reads or writes this Vote entry.
3. The Vote entry is archived. `has_voted` now returns `false`.
4. Voter calls `vote()` again. `has_voted` returns `false`. The second vote is
   accepted and `yes_votes` is incremented again.

**Preconditions for the attack:**
- The voting period must still be open after 150 days. The voting period is set
  by `Config.voting_period`, which is validated only to be `>= 1`. If a
  deployer configures an extremely long voting period (more than 2,592,000
  ledgers, i.e., more than ~150 days), this window is reachable in normal
  operation.
- With the default-like parameter of 17,280 ledgers (~24 hours), the voting
  period closes long before 150 days. In that configuration the double-vote
  window does not exist because voting would already be closed by the time the
  Vote entry could expire.
- However, the contract imposes no upper bound on `voting_period`. A deployer
  could set `voting_period = 3_000_000` (>150 days), creating a window where
  Vote entries expire while voting is still open.

**Impact:** Vote integrity is compromised for proposals with an unusually long
voting period. The double-vote inflates `yes_votes` or `no_votes` and could
shift the outcome of a proposal.

**Mitigation options (not implemented — see Out of Scope):**
- Call `extend_ttl` inside `has_voted`, or use `get` instead of `has` (which
  would require changing the return type).
- Cap `voting_period` at a value well below `PERSISTENT_TTL_BUMP` (e.g., max
  `1_000_000` ledgers ≈ 58 days).
- Document the constraint prominently for deployers.

**Current recommendation for deployers:** Keep `voting_period` well below
`PERSISTENT_TTL_BUMP` (2,592,000 ledgers). A `voting_period` greater than
~2,500,000 ledgers should be considered unsafe given the current TTL strategy.

### 6. `DataKey::Delegation(voter)` (persistent storage)

| Property | Value |
|----------|-------|
| Storage type | Persistent |
| Written by | `save_delegation`, `remove_delegation` |
| Read by | `load_delegation` |
| TTL bumped on write | Yes — `save_delegation` calls `extend_ttl` |
| TTL bumped on read | No — `load_delegation` calls `.get()` without `extend_ttl` |
| Risk | Moderate |

A `Delegation` entry is set when a voter delegates and removed when they revoke.
If neither action is taken for 150 days and no other write touches the entry,
it is archived.

**Impact of archival:** `load_delegation` returns `None` — as if the voter had
never delegated. The voter could then vote directly (since `has_voted` checks
their delegation status before every vote). The delegate who was accumulating
the voter's weight would lose it. Voting weight would be miscounted, potentially
allowing both the original voter and their (archived) delegate to vote for the
same proposal.

**Risk level:** Moderate. A delegation is only written once at delegation time.
If the voter is active (casts votes or re-delegates within 150 days), the entry
is refreshed. The risk is highest for long-lived delegations where neither
party interacts with the contract for over 150 days.

### 7. `DataKey::DelegationCount(delegate)` (persistent storage)

| Property | Value |
|----------|-------|
| Storage type | Persistent |
| Written by | `increment_delegation_count`, `decrement_delegation_count` |
| Read by | `delegation_count` |
| TTL bumped on write | Yes — both increment and decrement call `extend_ttl` |
| TTL bumped on read | No — `delegation_count` calls `.get()` without `extend_ttl` |
| Risk | Low-to-moderate |

`DelegationCount` is updated whenever any delegation to the delegate is
created or revoked. If a delegate accumulates delegations and then all activity
stops for 150 days, the count entry could be archived. `delegation_count` would
then return `0` (the `.unwrap_or_default()` fallback), and the delegate's vote
weight would be under-counted.

**Impact:** Vote weight calculation in `cast_vote` underestimates the delegate's
power. This benefits neither the delegate nor the protocol — it simply reduces
the effective vote count. It does not allow double voting directly.

---

## Risk summary table

| DataKey | Storage | TTL bumped on read | Archival impact | Risk level |
|---------|---------|-------------------|-----------------|------------|
| `Config` | Instance | Yes (via writes) | Contract unusable until restored | Very low |
| `Admin` | Instance | Yes (via writes) | Admin actions fail until restored | Very low |
| `ProposalCount` | Instance | Yes (via writes) | New proposals fail until restored | Very low |
| `Proposal(id)` | Persistent | Yes (`load_proposal`) | `ProposalNotFound` for that proposal | Low |
| `Vote(id, voter)` | Persistent | **No** | **Double vote possible if voting period > ~150 days** | **Elevated** |
| `Delegation(voter)` | Persistent | No | Voter treated as undelegated; possible double-vote with long delegations | Moderate |
| `DelegationCount(delegate)` | Persistent | No | Delegate's vote weight underestimated | Low-to-moderate |

---

## Should `has_voted` extend TTL?

Yes, if the contract is intended to support voting periods longer than
~150 days. The fix would be to replace:

```rust
// Current implementation — does NOT extend TTL
pub fn has_voted(env: &Env, proposal_id: u64, voter: &Address) -> bool {
    env.storage()
        .persistent()
        .has(&DataKey::Vote(proposal_id, voter.clone()))
}
```

with a version that also bumps the TTL on read:

```rust
// Proposed fix — extends TTL on every existence check
pub fn has_voted(env: &Env, proposal_id: u64, voter: &Address) -> bool {
    let key = DataKey::Vote(proposal_id, voter.clone());
    let exists = env.storage().persistent().has(&key);
    if exists {
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_BUMP, PERSISTENT_TTL_BUMP);
    }
    exists
}
```

This change is out of scope for this issue (which is documentation-only), but
is noted here for the benefit of a future contributor.

---

## Conclusion

The most significant TTL-related risk in the current implementation is the
`DataKey::Vote` entry. It is written once and never refreshed on subsequent
reads. If the voting period exceeds approximately 150 days (2,592,000 ledgers),
a voter whose Vote entry expires during the open voting window can cast a second
vote on the same proposal.

For typical governance configurations (voting period of hours to weeks),
this risk is not reachable. Deployers should document the maximum safe
`voting_period` as part of their deployment checklist.

All other storage entries have lower risk profiles: instance entries are
refreshed by routine contract activity, Proposal entries are bumped on every
read, and Delegation/DelegationCount entries have moderate risk but no immediate
double-vote mechanism for typical voting periods.
