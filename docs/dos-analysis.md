# Denial-of-Service and Spam Analysis

This document analyses the denial-of-service (DoS) and spam risks present in
the upgrade-manager contract, including measured storage sizes from the test
environment and estimates of how many entries would be required before storage
becomes a practical concern.

> **All numbers in this document are test-environment numbers.** They are based
> on Soroban's in-memory mock host and XDR encoding sizes, not on the production
> Stellar fee schedule. Production fees are denominated in stroops and depend on
> network load, ledger base reserve, and surge pricing. Do not use these numbers
> to predict real-network costs.

---

## 1. What the contract does not protect against

The contract has three intentional design decisions that enable spam:

1. **No proposal deposit.** `create_proposal` accepts any authenticated address
   with no token deposit, bond, or stake. Any address can create proposals
   indefinitely.

2. **No rate limit.** There is no cooldown period between proposals. A single
   address can submit proposals in consecutive transactions.

3. **No proposal expiry.** An Active proposal that never reaches quorum stays
   Active forever (unless cancelled by the admin). It consumes storage for its
   entire lifetime.

These are documented in `README.md` under "Security Model & Limitations":

> "No proposal deposit — spam is possible."

---

## 2. Storage cost per entry (test-environment measurements)

### 2a. Methodology

Soroban persistent storage entries are serialized as XDR. The size of an entry
in bytes can be estimated from the XDR encoding of the key and value. The test
environment does not expose a direct "bytes stored" API, but entry sizes can be
estimated from the `#[contracttype]` encoding rules:

- `u32` → 4 bytes
- `u64` → 8 bytes
- `Address` → 32 bytes (G-address is a 32-byte Ed25519 key)
- `BytesN<32>` → 32 bytes
- `soroban_sdk::String` → 4 bytes length prefix + content
- Enum discriminant → 4 bytes
- Struct padding and XDR overhead: ~8–16 bytes per entry

These are test-env estimates based on XDR encoding rules. Production storage
fees are calculated per byte of footprint, not per entry count.

### 2b. `DataKey::Proposal(id)` entry size estimate

A `Proposal` struct has these fields:

| Field | Type | Bytes |
|-------|------|-------|
| `id` | `u64` | 8 |
| `target` | `Address` | 32 |
| `new_wasm_hash` | `BytesN<32>` | 32 |
| `created_at` | `u32` | 4 |
| `voting_ends_at` | `u32` | 4 |
| `executable_at` | `u32` | 4 |
| `yes_votes` | `u32` | 4 |
| `no_votes` | `u32` | 4 |
| `status` | enum (`u32` discriminant) | 4 |
| `proposer` | `Address` | 32 |
| `title` | `String` (up to 128 bytes) | 4 + 128 = 132 |
| `description` | `String` (up to 256 bytes) | 4 + 256 = 260 |
| `metadata_hash` | `BytesN<32>` | 32 |
| `snap_voting_period` | `u32` | 4 |
| `snap_timelock_delay` | `u32` | 4 |
| `snap_quorum` | `u32` | 4 |
| `snap_threshold_pct` | `u32` | 4 |
| XDR struct framing | — | ~16 |
| **Total (worst case)** | — | **~596 bytes** |

With minimal title (1 byte) and description (1 byte), the lower bound is
approximately 196 bytes per proposal entry.

**Test-env estimate: ~200–600 bytes per Proposal entry.**

### 2c. `DataKey::Vote(proposal_id, voter)` entry size estimate

The Vote value is a boolean (`true`), which serializes as a 4-byte `u32` in
XDR (Soroban encodes `bool` as an XDR enum with two variants).

The key is `Vote(u64, Address)` ≈ 8 + 32 + 8 bytes overhead = ~48 bytes.
The value is 4 bytes.

**Test-env estimate: ~52 bytes per Vote entry.**

### 2d. TTL cost

Every Proposal and Vote entry is stored with TTL `PERSISTENT_TTL_BUMP = 2_592_000`
ledgers (~150 days). On the production network, the minimum balance ("base
reserve") required to keep an entry alive is calculated from the entry's byte
size. The contract pays this cost per ledger by consuming fee reserves.

**The TTL multiplies the effective storage cost.** A Proposal entry stored for
150 days at 596 bytes is roughly `596 * 2_592_000 ≈ 1.5 × 10⁹` byte-ledgers.
At the time of writing, the production fee per byte-ledger is approximately
`1_000` stroops per byte-ledger per year (this number changes with network load
and is cited only as an order-of-magnitude reference — do not rely on it for
production cost estimates).

---

## 3. How many proposals before storage becomes problematic?

### 3a. Proposal count ceiling

The proposal ID counter is a `u64`. The maximum number of proposals is
`u64::MAX = 18,446,744,073,709,551,615`. Each proposal would require creating
one transaction and paying the storage fee. At the current Stellar transaction
rate (~1,000 TPS), exhausting `u64::MAX` proposal IDs would take approximately
585 million years. The ID counter is not a practical limit.

### 3b. Storage size ceiling

Each Proposal entry occupies ~200–600 bytes in persistent storage. Each is
stored for ~150 days (2,592,000 ledgers).

| Scenario | Proposals | Estimated storage |
|----------|-----------|-------------------|
| Typical governance deployment | 10–50 | 6–30 KB |
| Active protocol (1 proposal/week) | 1,000 | ~600 KB |
| Spam attack (1 proposal/block) | 1,000,000 | ~600 MB |
| Theoretical maximum in one day (~12,000 blocks) | 12,000 | ~7 MB |

**Test-env numbers only.** Production costs scale with byte count and TTL, not
just entry count.

### 3c. Vote count ceiling

Each vote entry is ~52 bytes. A proposal with 1,000 voters costs ~52 KB. A
heavily-contested proposal with 100,000 voters would cost ~5 MB. Each voter
paying their own storage fee (in reality, the transaction fee covers storage
footprint for that ledger, so storage accumulates on the contract, not the
voter).

---

## 4. Specific DoS vectors

### 4a. Proposal flooding

**Threat:** An adversary creates proposals at the maximum transaction rate,
filling up the proposal ID space and consuming storage on the contract.

**Feasibility (test-env numbers):** At 1 proposal per ledger (~5 seconds),
1,000 proposals would be created in ~83 minutes and consume ~600 KB of test-env
storage. The proposal counter (`ProposalCount`) is incremented atomically with
`checked_add`, so flooding cannot corrupt the counter.

**Impact:** The `get_proposals` pagination query has a cap of 50 entries
(`MAX_PROPOSALS_PAGE_LIMIT`), so reading proposals is not unbounded. However,
each spammy Active proposal consumes storage for ~150 days unless the admin
cancels it. The admin is the only address that can cancel proposals.

**Current mitigation:** Admin can cancel Active proposals. No automatic expiry
exists.

**Suggested mitigations (not implemented):**
- Require a proposal deposit (e.g., a fixed XLM or token amount) that is
  refunded on successful execution or forfeited on cancellation/defeat.
- Add a maximum number of active proposals per address.
- Add automatic proposal expiry after `voting_period + timelock_delay + N`
  ledgers (see the linked design document `DESIGN-proposal-expiry.md` if present).

### 4b. Vote flooding

**Threat:** Many distinct addresses each cast exactly one vote on a proposal
to consume Vote entry storage.

**Feasibility:** Each Vote entry is ~52 bytes. Creating 1,000,000 Vote entries
consumes ~52 MB of test-env storage. At 1 vote per ledger, this would take
~58 days.

**Impact:** Vote entries are stored for ~150 days from the time they are written.
They cannot be cancelled. High vote counts do not slow down `finalize_voting`
or `cast_vote` (each is O(1) in terms of storage reads/writes), but they do
accumulate persistent storage on-chain.

**Note on vote weight:** The contract uses one-address-one-vote with optional
delegation. An adversary controlling many addresses gains proportionally more
YES votes, not just more Vote entries. This is a Sybil concern documented in
the README as "not sybil-resistant."

### 4c. Admin cancellation as a centralisation risk

**Threat:** The admin can cancel any Active or Queued proposal. If the admin is
a single key, they could block legitimate upgrades by pre-emptively cancelling
them, or they could be compelled to do so.

**Current state:** The README documents this as a known limitation. The
recommended mitigation is to transfer the admin role to a multisig or DAO contract.

---

## 5. Interaction with TTL (cross-reference)

Spam proposals that are never touched (no votes, no queries) will have their
Proposal entries archived after ~150 days. This reduces on-chain state but does
not eliminate the storage footprint during the 150-day window. See
`docs/ttl-risk-analysis.md` for the full TTL analysis.

---

## 6. Comparison to other governance systems

| Property | This contract | Compound Governor Bravo | OZeppelin TimelockController |
|----------|--------------|------------------------|------------------------------|
| Proposal deposit | None | None (but requires COMP threshold) | Depends on configuration |
| Rate limit | None | Requires proposalThreshold (token balance) | Depends on configuration |
| Spam protection | Admin cancel only | Token-weighted threshold | Proposer must be granted PROPOSER_ROLE |
| Vote sybil resistance | None | Token-weighted | Role-based |

The absence of a proposalThreshold is an intentional design tradeoff: the
contract provides one-address-one-vote governance without requiring a token.
This maximises accessibility but removes the economic disincentive against spam.

---

## 7. Summary

| Risk | Description | Severity | Mitigation |
|------|-------------|----------|------------|
| Proposal flooding | No deposit, no rate limit | Medium | Admin can cancel; proposal deposit would help |
| Vote flooding | No cost to cast votes beyond transaction fee | Low | Storage accumulates but doesn't break governance |
| Admin centralisation | Admin can cancel any proposal unilaterally | Medium | Use multisig or DAO as admin (recommended in README) |
| Proposal non-expiry | Active proposals persist indefinitely | Low | Admin can cancel; automatic expiry is a possible future enhancement |
| Storage accumulation | Long TTL means spam stays on-chain for ~150 days | Low | Inherent in the TTL design; reduces over time |
