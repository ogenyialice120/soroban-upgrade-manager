# Target Contract Review Checklist

A practical, line-by-line checklist for reviewing a **target** contract before
it is upgraded through the Soroban Upgrade Manager. Work through it before a
proposal is created, and attach the completed checklist (with file/line
references) to the proposal description so voters can verify it.

Every item below is backed by a concrete code pattern in the reference
implementation, `contracts/example-target/src/lib.rs`. When this checklist and
that source disagree, the source takes precedence. Related reading:
`docs/example-target-design.md` (why the target is built this way),
`docs/wasm-compatibility.md` (item 3), `docs/reentrancy-analysis.md`
(items 4 and 6), and the README "Security Model & Limitations" section, whose
"Target must authenticate the manager" limitation is exactly item 1.

---

## 1. `upgrade()` authenticates the manager — [ ] pass / [ ] fail

The target's upgrade entry point must call `manager.require_auth()` on the
stored manager address **before** replacing its WASM. Without it, anyone who can
reach the target can call `upgrade()` directly and bypass governance entirely
(the manager's `execute()` being permissionless is safe only because the target
polices its own upgrade entry point).

Reference implementation (`example-target/src/lib.rs`):

```rust
pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
    let manager: Address = env
        .storage()
        .instance()
        .get(&soroban_sdk::symbol_short!("manager"))
        .expect("manager not set");
    // Only the stored manager may trigger an upgrade.
    manager.require_auth();
    env.deployer().update_current_contract_wasm(new_wasm_hash);
}
```

Reviewer actions:

- Confirm the address being authenticated is the **stored manager**, not a
  caller-supplied parameter and not `env.storage()`-unverified input.
- Confirm the auth check is on the path of *every* WASM-replacing entry point,
  not just one of them (no second "admin upgrade" or "emergency upgrade"
  function without its own auth).
- Check for look-alike bugs: `caller.require_auth()` where `caller` is the
  immediate transaction invoker is **not** equivalent — the manager contract
  invokes `upgrade()`, so the authenticated address must be the manager.

Proof in the test suite: `test_real_example_target_upgrade_rejects_non_manager`
(real `example-target`, no mocked auths — `upgrade()` fails when the manager has
not authorized the call) and the no-mock sub-case inside
`test_governance_upgrade_executed_through_manager` (a `FixtureTarget` with the
same pattern rejects a direct `upgrade()` call).

## 2. Manager address is stored at deploy time — [ ] pass / [ ] fail

The manager address must be persisted by the constructor, in the same
transaction that deploys the contract, not by a separate post-deploy initializer
that a third party could call first.

Reference implementation:

```rust
pub fn __constructor(env: Env, manager: Address) {
    // The manager is stored at deploy time. The manager is a contract address
    // and cannot sign, so we intentionally do NOT call require_auth() here.
    env.storage()
        .instance()
        .set(&soroban_sdk::symbol_short!("manager"), &manager);
}
```

Reviewer actions:

- Confirm the stored value cannot be changed after deployment (no `set_manager`
  entry point; storage key written only here).
- Confirm there is no separate `initialize(manager)` function that races the
  deployer. See `docs/example-target-design.md`, "Front-running prevention".

Proof: `test_real_example_target_deployed_with_contract_manager_without_mock_auths`
deploys the real example-target with a contract address as manager and reads it
back via `get_manager()`.

## 3. Storage layout is compatible across the old and new WASM — [ ] pass / [ ] fail

`update_current_contract_wasm()` replaces code and **keeps storage**, so the
proposed new WASM must read the existing instance/persistent entries with the
same key and value types, in the same storage tier. A mismatch can brick the
target.

Reference pattern in `example-target`: all cross-version state is a single
instance-storage key, `symbol_short!("manager") → Address`, written only by the
constructor and never re-typed; the only thing the `v2` build changes is the
value `version()` returns (`1` → `2`), i.e. code, not layout.

Reviewer actions (full criteria in `docs/wasm-compatibility.md`):

- Diff the storage keys and value types between the old and new builds: no
  renamed, re-typed, retiered (instance ↔ persistent), or removed keys that the
  new code reads.
- New keys must tolerate absence (sensible default) on pre-upgrade state.
- Run the compatibility check tooling named in the README's "Recommended
  Workflow" and link the report in the proposal description.

Proof (upgrade succeeds against unchanged layout):
`test_real_wasm_upgrade_v1_to_v2_through_manager` and
`test_governance_upgrade_executed_through_manager`.

## 4. No reentrancy or extra state changes inside `upgrade()` — [ ] pass / [ ] fail

`upgrade()` runs target-controlled code in the middle of the manager's
`execute()` transaction. Keep it minimal: load the stored manager, authenticate,
swap the WASM, return. In particular, do not call back into the manager or into
other contracts from inside `upgrade()` — the manager survives such callbacks
(see `docs/reentrancy-analysis.md`), but nothing in the target requires them, and
every external call added here widens its own reentrancy surface.

Reference implementation: the body of `upgrade()` shown in item 1 contains
exactly one external-facing host call (`update_current_contract_wasm`) and no
`env.invoke_contract` / cross-contract calls at all.

Reviewer actions:

- Confirm no cross-contract invocations inside `upgrade()`.
- Confirm no writes to the target's own storage after the WASM swap begins (code
  has already been replaced at that point; effects belong before the swap).
- Confirm no event publications or storage mutations that only make sense in the
  pre-upgrade code's vocabulary.

## 5. Constructor is atomic and one-shot — [ ] pass / [ ] fail

The initializer that stores the manager must run exactly once, atomically with
deployment, and must be un-callable afterwards. Soroban constructors satisfy
this by construction; the review point is that the target does not add a
*second*, re-callable initializer.

Reference implementation: state is set only in `__constructor` (shown in item 2),
which the Soroban host invokes during deployment and cannot be re-invoked; the
module doc comment of `example-target/src/lib.rs` records this as the deliberate
front-running defense, and there is no separate `initialize()` entry point to
audit.

Reviewer actions:

- Confirm no public `initialize`/`setup`/`set_manager` function exists at all.
- If the target genuinely needs post-deploy configuration, require that it be
  admin-gated with its own `require_auth`, never writable by the manager address
  alone, and impossible to re-point the stored manager.

Proof: `test_real_example_target_deployed_with_contract_manager_without_mock_auths`.

## 6. `update_current_contract_wasm` is called last, after auth — [ ] pass / [ ] fail

Inside `upgrade()`, the WASM swap must be the final action and must come after
the `manager.require_auth()` check. The manager's own `execute()` applies
checks-effects-interactions on its side (status → `Executed`, saved, event
emitted, then `invoke_upgrade`); the target should mirror the same ordering so
that by the time untrusted code execution resumes (the new WASM), all checks
have passed and all intended effects are already ordered.

Reference implementation — note the ordering inside `upgrade()`:

```rust
manager.require_auth();                                      // check first
env.deployer().update_current_contract_wasm(new_wasm_hash); // swap last
```

Reviewer actions:

- Confirm `require_auth` precedes the swap and that nothing follows the swap in
  the function body.
- Confirm the swap uses the `new_wasm_hash` argument passed through from the
  proposal, not a hash read from the target's own storage or from a constant.
- Confirm a failed auth aborts before any state change (no writes above the auth
  check that assume the swap will happen).

Proof: `test_real_example_target_upgrade_rejects_non_manager` (auth failure
aborts with no swap) and `test_failed_upgrade_leaves_proposal_queued` (a failed
target call reverts the whole transaction, leaving the manager's proposal
`Queued`).

---

## Extra checks worth recording

These are not part of the six core items but make the review auditable:

- **Stable read-only surface:** keep entry points such as `version()` and
  `get_manager()` stable across versions so post-upgrade verification tooling
  keeps working. `example-target` keeps both, and `version()` is how the test
  suite proves v1 → v2 upgrades (`test_real_wasm_upgrade_v1_to_v2_through_manager`).
- **TTL hygiene:** the target's instance storage must stay alive across the
  governance timeline; the reference target relies on the constructor write plus
  the manager's TTL bumps during execution (see `docs/storage-layout.md`).
- **Auth-free surface audit:** list every entry point of the target and mark it
  read-only (no storage writes) — this is the `example-target` set
  (`version`, `get_manager`) — so nothing writable exists outside
  `upgrade()`.

## Outcome

A target passes review when all six core items are pass, the compatibility
report from item 3 is attached to the proposal, and the reviewer has recorded
file/line evidence for each item. Any fail item means the target is unsafe to
upgrade through the manager until it is fixed — most critically item 1, whose
absence lets any address bypass governance by calling the target directly.
