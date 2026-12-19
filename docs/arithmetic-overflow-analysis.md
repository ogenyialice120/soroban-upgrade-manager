# Arithmetic Overflow Analysis

This document reviews every arithmetic operation in
`contracts/upgrade-manager/src/governance.rs` and
`contracts/upgrade-manager/src/timelock.rs`, verifying which operations use
overflow-safe arithmetic and documenting the worst-case value that each
operation can produce.

---

## Summary

| File | Operation | Operand types | Protection | Could overflow? |
|------|-----------|---------------|------------|-----------------|
| `governance.rs` | `current_ledger + config.voting_period` (`create_proposal`) | `u32 + u32` | `checked_add` → `Error::Overflow` | Theoretically yes; prevented |
| `governance.rs` | `current + 1` (`next_proposal_id`) | `u64 + 1` | `checked_add` → `Error::Overflow` | Theoretically yes; prevented |
| `governance.rs` | `1u32 + delegation_count` (`cast_vote` weight) | `u32 + u32` | `checked_add` → `Error::Overflow` | Theoretically yes; prevented |
| `governance.rs` | `yes_votes + weight` (`cast_vote`) | `u32 + u32` | `checked_add` → `Error::Overflow` | Theoretically yes; prevented |
| `governance.rs` | `no_votes + weight` (`cast_vote`) | `u32 + u32` | `checked_add` → `Error::Overflow` | Theoretically yes; prevented |
| `governance.rs` | `yes_votes + no_votes` (`finalize_voting`) | `u32 + u32` | `checked_add` → `Error::Overflow` | Theoretically yes; prevented |
| `governance.rs` | `current_ledger + snap_timelock_delay` (`finalize_voting`) | `u32 + u32` | `checked_add` → `Error::Overflow` | Theoretically yes; prevented |
| `governance.rs` | `yes_votes as u64 * 100` (threshold check) | `u64 * u64` | Safe by type widening (see §4) | No |
| `governance.rs` | `total_votes as u64 * threshold_pct as u64` (threshold check) | `u64 * u64` | Safe by type widening (see §4) | No |
| `governance.rs` | `current + 1` (`increment_delegation_count`) | `u32 + u32` | `checked_add` + `expect` panic | Theoretically yes; panics |
| `governance.rs` | `current.saturating_sub(1)` (`decrement_delegation_count`) | `u32 - u32` | `saturating_sub` (saturates to 0) | No |
| `timelock.rs` | `executable_at.saturating_sub(current)` (`ledgers_until_executable`) | `u32 - u32` | `saturating_sub` (saturates to 0) | No |
| `lib.rs` | `offset + limit as u64` (`get_proposals`) | `u64 + u64` | `checked_add` with `.unwrap_or(count)` fallback | No |
| `lib.rs` | `id += 1` loop (`get_proposals`) | `u64 + 1` | Bare `+=`; bounded by `end` which is `≤ count ≤ u64::MAX` | Effectively no (see §5) |

---

## 1. `governance.rs` — `create_proposal`

```rust
let voting_ends_at = current_ledger
    .checked_add(config.voting_period)
    .ok_or(Error::Overflow)?;
```

**Operands:** both `u32`.  
**Worst case:** `u32::MAX (4_294_967_295) + u32::MAX` would overflow, but
`config.voting_period` is validated to be `>= 1` only. In practice Stellar
ledger sequence numbers are far below `u32::MAX` (the network launched with
sequence 0 and advances ~one ledger per 5 seconds; exceeding `u32::MAX` would
take roughly 680 years), but the code does not rely on that assumption.  
**Protection:** `checked_add` returns `None` on overflow; `.ok_or(Error::Overflow)?`
propagates `Error::Overflow (15)` to the caller. **Safe.**

---

## 2. `governance.rs` — `next_proposal_id`

```rust
let current: u64 = env.storage().instance().get(&key).unwrap_or(0u64);
let next = current.checked_add(1).ok_or(Error::Overflow)?;
```

**Operands:** `u64 + 1`.  
**Worst case:** At `u64::MAX` (18,446,744,073,709,551,615) the add would wrap.
Creating `u64::MAX` proposals on Stellar is physically impossible (each proposal
costs storage fees and each requires a ledger round-trip), but the code does not
rely on that assumption.  
**Protection:** `checked_add` + `Error::Overflow`. **Safe.**  
**Test coverage:** `test_proposal_id_overflow` manually sets `ProposalCount` to
`u64::MAX` and asserts the next `propose_upgrade` returns `Error::Overflow`.

---

## 3. `governance.rs` — `cast_vote` (weight, yes_votes, no_votes)

```rust
let weight: u32 = 1u32
    .checked_add(delegation_count(env, &voter))
    .ok_or(Error::Overflow)?;

if approve {
    proposal.yes_votes = proposal
        .yes_votes
        .checked_add(weight)
        .ok_or(Error::Overflow)?;
} else {
    proposal.no_votes = proposal
        .no_votes
        .checked_add(weight)
        .ok_or(Error::Overflow)?;
}
```

Three separate `checked_add` calls protect three separate additions.

**Weight calculation (`1 + delegation_count`):** `delegation_count` is a `u32`
counter incremented in `increment_delegation_count`. Worst case is
`1 + u32::MAX`, which overflows. Accumulating `u32::MAX` delegations is
economically implausible but the code handles it via `Error::Overflow`. **Safe.**

**Vote accumulation (`yes_votes + weight` / `no_votes + weight`):** Each field
is `u32`. The maximum achievable value equals `total_voters * max_weight`. Since
both `yes_votes` and `no_votes` are `u32`, the sum of both is bounded by
`u32::MAX * 2`, which is caught by the `checked_add` in `finalize_voting`
(§5 below). **Safe.**

---

## 4. `governance.rs` — `finalize_voting` (threshold calculation)

```rust
let total_votes = proposal
    .yes_votes
    .checked_add(proposal.no_votes)
    .ok_or(Error::Overflow)?;

let passed = total_votes >= proposal.snap_quorum
    && (proposal.yes_votes as u64 * 100)
        >= (total_votes as u64 * proposal.snap_threshold_pct as u64);
```

### 4a. `yes_votes + no_votes`

**Operands:** `u32 + u32`.  
**Protection:** `checked_add` → `Error::Overflow`. **Safe.**

### 4b. `yes_votes as u64 * 100`

**Operands:** `u64 * u64` (the constant `100` is a `u64` literal after the
cast).  
**Worst case:** `u32::MAX as u64 * 100 = 4_294_967_295 * 100 = 429_496_729_500`.  
`u64::MAX = 18_446_744_073_709_551_615`. The product fits with room to spare.  
**Overflow risk:** None. The `as u64` widening cast is lossless for all `u32`
values and `u32::MAX * 100` is well within `u64` range. **Safe — no checked
arithmetic needed.**

### 4c. `total_votes as u64 * threshold_pct as u64`

**Operands:** `u64 * u64`.  
`total_votes` is a `u32` (capped by `checked_add` at step 4a), so at most
`u32::MAX = 4_294_967_295`.  
`threshold_pct` is bounded `1..=100` by `validate_config`.  
**Worst case:** `4_294_967_295 * 100 = 429_496_729_500`. Same calculation as
4b — fits in `u64`. **Safe — no checked arithmetic needed.**

---

## 5. `governance.rs` — `increment_delegation_count`

```rust
let current: u32 = env.storage().persistent().get(&key).unwrap_or(0u32);
let next = current.checked_add(1).expect("delegation count overflow");
```

**Protection:** `checked_add` is used, but `.expect` **panics** rather than
returning `Error::Overflow`. Panicking in a Soroban contract aborts the
transaction cleanly (the host traps), so there is no silent data corruption, but
the error is not surfaced as a typed `Error` variant like the other operations.

**Risk level:** Very low. Accumulating `u32::MAX` (4.3 billion) delegations to
a single address requires `u32::MAX` distinct `delegate()` transactions, which
is infeasible economically. Nevertheless, the behaviour is inconsistent with the
rest of the contract (which returns `Error::Overflow`).

**Verdict:** Functionally safe (transaction reverts on overflow). The inconsistency
with the rest of the contract (`.expect` vs `Error::Overflow`) is a minor style
issue, not a security risk.

---

## 6. `governance.rs` — `decrement_delegation_count`

```rust
let next = current.saturating_sub(1);
```

**Operands:** `u32 - u32`.  
`saturating_sub` returns 0 when the result would be negative (underflow).
Since a delegation counter should never go below 0, saturation to 0 is the
correct behaviour here.  
**Overflow risk:** None. **Safe.**

---

## 7. `timelock.rs` — `ledgers_until_executable`

```rust
proposal.executable_at.saturating_sub(current)
```

**Operands:** `u32 - u32`.  
`saturating_sub` returns 0 when `current >= executable_at`, which is exactly
the desired behaviour: "no ledgers remain" (execution is already permitted or the
proposal is not Queued).  
**Overflow risk:** None. **Safe.**

---

## 8. `lib.rs` — `get_proposals` (pagination arithmetic)

```rust
let end = offset.checked_add(limit as u64).unwrap_or(count).min(count);
```

**Protection:** `checked_add` with `.unwrap_or(count)` as fallback. If
`offset + limit` overflows `u64`, the end is clamped to `count`, which is the
correct behaviour (return everything up to `count`). **Safe.**

```rust
let mut id = offset;
while id < end {
    result.push_back(load_proposal(&env, id)?);
    id += 1;
}
```

**Bare `+=`:** The loop iterates from `offset` to `end - 1`. `end` is bounded
by `count` (a `u64` read from storage). The bare `+= 1` on `id` can only reach
`end`, which is at most `count`, which is at most `u64::MAX`. Reaching
`u64::MAX` in a single call is impossible because `limit` is capped to 50 by
`MAX_PROPOSALS_PAGE_LIMIT`. In all reachable executions `id` increments 50 times
at most, so there is no overflow risk. **Effectively safe.**

---

## Operation Checklist

| # | File | Function | Expression | Type | Protection | Risk |
|---|------|----------|------------|------|------------|------|
| 1 | governance.rs | `create_proposal` | `current_ledger + voting_period` | `u32` | `checked_add` → `Overflow` | None |
| 2 | governance.rs | `next_proposal_id` | `current + 1` | `u64` | `checked_add` → `Overflow` | None |
| 3 | governance.rs | `cast_vote` | `1 + delegation_count` (weight) | `u32` | `checked_add` → `Overflow` | None |
| 4 | governance.rs | `cast_vote` | `yes_votes + weight` | `u32` | `checked_add` → `Overflow` | None |
| 5 | governance.rs | `cast_vote` | `no_votes + weight` | `u32` | `checked_add` → `Overflow` | None |
| 6 | governance.rs | `finalize_voting` | `yes_votes + no_votes` | `u32` | `checked_add` → `Overflow` | None |
| 7 | governance.rs | `finalize_voting` | `current_ledger + snap_timelock_delay` | `u32` | `checked_add` → `Overflow` | None |
| 8 | governance.rs | `finalize_voting` | `yes_votes as u64 * 100` | `u64` | Type widening; product ≤ 4.29×10¹¹ | None |
| 9 | governance.rs | `finalize_voting` | `total_votes as u64 * threshold_pct as u64` | `u64` | Type widening; product ≤ 4.29×10¹¹ | None |
| 10 | governance.rs | `increment_delegation_count` | `current + 1` | `u32` | `checked_add` + `.expect` (panic) | None (panic ≠ overflow) |
| 11 | governance.rs | `decrement_delegation_count` | `current - 1` | `u32` | `saturating_sub` (→ 0) | None |
| 12 | timelock.rs | `ledgers_until_executable` | `executable_at - current` | `u32` | `saturating_sub` (→ 0) | None |
| 13 | lib.rs | `get_proposals` | `offset + limit as u64` | `u64` | `checked_add` + `.unwrap_or(count)` | None |
| 14 | lib.rs | `get_proposals` | `id += 1` (loop) | `u64` | Loop bound ≤ 50 iterations | None |

All 14 arithmetic operations are overflow-safe. No silent integer overflow is
possible in any reachable execution path.

---

## Notes on the Threshold Calculation Proof (operations 8 and 9)

The threshold comparison is:

```
(yes_votes as u64 * 100) >= (total_votes as u64 * threshold_pct as u64)
```

For this to overflow `u64`, either product must exceed `u64::MAX ≈ 1.84×10¹⁹`.

The maximum value of `yes_votes` and `total_votes` is `u32::MAX = 4,294,967,295`
(because they are `u32` fields and their addition is protected by `checked_add`
at step 6, so neither field can exceed `u32::MAX` individually).

```
u32::MAX as u64 * 100 = 429,496,729,500   ≈ 4.29 × 10¹¹
u64::MAX              = 18,446,744,073,709,551,615 ≈ 1.84 × 10¹⁹
```

The largest possible product is approximately 43 billion, which is about 43
million times smaller than `u64::MAX`. Neither multiplication can overflow.

`threshold_pct` is validated to be in `1..=100`, so the right-hand product is
at most `u32::MAX * 100`, identical to the worst case above.
