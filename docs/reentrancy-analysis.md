# Reentrancy Analysis: `execute()`

This document analyzes the reentrancy surface around the manager's `execute()`
entry point. It matches the code in `contracts/upgrade-manager/src/lib.rs`
(`execute`) and `contracts/upgrade-manager/src/governance.rs`
(`invoke_upgrade`, `cancel_proposal`, `create_proposal`, `cast_vote`,
`delegate`). `docs/checks-effects-interactions.md` describes the pattern this
analysis relies on; this file covers the attack surface specifically.

---

## The vector: `execute()` runs target-controlled code

`execute()` ends with a cross-contract call into the proposal's target:

```rust
// governance.rs
pub fn invoke_upgrade(env: &Env, target: &Address, new_wasm_hash: &BytesN<32>) {
    env.invoke_contract::<()>(
        target,
        &symbol_short!("upgrade"),
        vec![env, new_wasm_hash.to_val()],
    );
}
```

`target.upgrade(new_wasm_hash)` is arbitrary code chosen by whoever deployed the
target contract (the target of the governance vote, not the manager). Soroban
executes that code inside the same transaction as `execute()`, before the
manager's own WASM continues. Nothing the manager does can bound what that code
attempts, so the safe assumption is: **the target may call back into the
upgrade-manager mid-`execute()`.**

A hostile target therefore gets one synchronous window in which it can invoke
any manager entry point while the upgrade transaction is still open.

---

## The contract-level defense: status is written before the external call

`execute()` applies checks-effects-interactions. The state transition is
persisted **before** `invoke_upgrade` crosses the contract boundary:

```rust
// lib.rs — execute()
let mut proposal = load_proposal(&env, proposal_id)?;

// CHECKS — Queued status + elapsed timelock
assert_timelock_passed(&env, &proposal)?;

// EFFECTS — final state written before the external call
proposal.status = ProposalStatus::Executed;
governance::save_proposal(&env, &proposal);

// also an effect, emitted before the external call
emit_executed(&env, proposal_id);

// INTERACTIONS — target-controlled code runs here
invoke_upgrade(&env, &proposal.target, &proposal.new_wasm_hash);
```

Soroban buffers storage writes per transaction, and buffered writes are visible
to subsequent contract invocations within that same transaction. So when the
target's `upgrade()` starts running, a callback into the manager re-reads the
proposal through `load_proposal` and observes `ProposalStatus::Executed`, not
`Queued`.

### Re-entering `execute()` fails with `NotQueued`

A re-entrant `execute(proposal_id)` walks exactly the same path as any other
caller:

1. `load_proposal` returns the proposal with `status == Executed`.
2. `assert_timelock_passed` checks `proposal.status != ProposalStatus::Queued`
   and returns `Error::NotQueued` immediately (see `timelock.rs`).

The re-entrant call cannot reach `invoke_upgrade` a second time. This is the
same failure the second top-level call produces, proven by
`test_double_execute_fails`: after one successful `execute`, a second
`try_execute` returns `Err(Ok(Error::NotQueued))`. Reentrancy gets no different
outcome than an ordinary repeated call — the proposal cannot be double-executed
even though the first transaction has not committed yet.

### Soroban-side context (defense in depth)

The host contributes two properties that narrow the window further:

- **Single-threaded, depth-bounded execution.** Calls are synchronous; the
  re-entrant call completes before the outer `upgrade()` returns. There is no
  concurrent interleaving of reads and writes.
- **All-or-nothing transaction atomicity.** If the target's `upgrade()` fails or
  panics after performing nested manager calls, the entire transaction —
  including the nested writes and the `Executed` status write — reverts. This is
  the rollback documented and proven by
  `test_failed_upgrade_leaves_proposal_queued`: a target whose `upgrade()` fails
  leaves the proposal `Queued`, because the buffered `save_proposal(Executed)`
  write is discarded with the transaction.

The contract-level status write is the deliberate defense; the host properties
are the reason a failed attempt cannot leave partial state behind.

---

## Can the target call other entry points during the window?

Yes — any entry point, signed or unsigned. Two different outcomes follow.

### Admin-gated calls: fail on address equality, not on signatures

`cancel`, `update_config`, and `transfer_admin` go through
`governance::require_admin`, which has two gates:

```rust
// governance.rs
pub fn require_admin(env: &Env, caller: &Address) -> Result<(), Error> {
    caller.require_auth();
    let admin = load_admin(env)?;
    if caller != &admin {
        return Err(Error::Unauthorized);
    }
    Ok(())
}
```

The signature gate is not a reliable barrier during reentrancy: contract
addresses authenticate implicitly when they appear in the current invocation
tree, and the target contract is executing, so `caller.require_auth()` can
succeed for the target's own address. The address-equality gate is what stops
the attack: `caller` (the target contract's address) is compared against the
stored admin address, and unless the target contract *is* the admin, every
admin action returns `Error::Unauthorized`. The residual trust assumption is
therefore precise and narrow: **a target contract that is itself the admin of
the manager can cancel, reconfigure, or re-assign the admin mid-`execute()`.**
That is not a reentrancy bug — an admin address already holds those powers in
any transaction — but operators should not set a target contract as the
manager's admin.

### Open and signer-scoped calls: possible, and worth nothing extra

- `cancel` on a *different*, still-active or queued proposal is admin-gated as
  above, so it fails for the same `Unauthorized` reason unless the target is the
  admin.
- `propose_upgrade`, `vote`, `delegate`, and `revoke_delegation` can succeed
  with the target contract's address acting as proposer/voter, because those
  entry points are signer-scoped and the target's address can authenticate as
  described above. This grants no privilege the target did not already have:
  proposal creation and voting are permissionless for any address, the target
  only gets its own one vote, and no proposal deposit or identity gate exists
  for anyone (see README "Security Model & Limitations"). A hostile target can
  spam proposals and vote on them — as can any address — but cannot accelerate
  its own upgrade: creating a new proposal starts a fresh voting period, and the
  new proposal still has to pass vote + finalize + timelock before any `execute`
  becomes possible.
- `finalize` and the getters need no auth by design, so the target can call
  them — with the same effects any address gets. `finalize` on an Active
  proposal merely closes voting per the snapshotted rules; it cannot flip an
  already-`Executed` or `Defeated` proposal (`VotingClosed`).

All nested effects ride the same transaction: if the outer `upgrade()` fails,
they are reverted together with the `Executed` write.

---

## Summary

| Re-entrant call from target's `upgrade()` | Outcome | Why |
|---|---|---|
| `execute(same proposal)` | `Err(NotQueued)` | status already `Executed` (written before the external call) |
| `execute(other Queued proposal)` | runs — if its own timelock passed | each proposal gates independently; this is a separate, already-approved upgrade, not a double execution |
| `cancel`, `update_config`, `transfer_admin` | `Err(Unauthorized)` unless target contract is the admin | `require_admin` compares caller address to stored admin |
| `propose_upgrade`, `vote`, `delegate` | succeeds as the target's own address | signer-scoped and permissionless; grants no extra power |
| `finalize`, getters | succeeds | auth-free by design; state-machine checks still apply |

Verified behavior anchoring this analysis: `test_double_execute_fails`
(second `execute` → `NotQueued`) and
`test_failed_upgrade_leaves_proposal_queued` (failed target call → proposal back
to `Queued`). Both live in `contracts/upgrade-manager/src/test.rs`.
