# Clippy Pedantic Report

**Issue:** #217  
**Command run:** `cargo clippy --workspace --all-targets -- -W clippy::pedantic 2>&1 | tee /tmp/clippy-pedantic.txt`  
**Date:** 2025-01-20  
**Toolchain:** Rust 1.88.0  
**Baseline:** `cargo clippy --workspace --all-targets -- -D warnings` → 0 warnings (clean)

---

## Summary

Running with `-W clippy::pedantic` produced **183 raw warning lines** across the
workspace. Many are duplicates (lib vs lib-test targets). After deduplication by
unique source location there are approximately **174 unique instances** across all
crates, broken down below.

| Lint | Count (unique) | Category |
|------|---------------|----------|
| `clippy::doc_markdown` | 79 | Style |
| `clippy::needless_pass_by_value` | 58 | Style / Correctness |
| `clippy::must_use_candidate` | 15 | Style |
| `clippy::items_after_statements` | 9 | Style |
| `clippy::missing_panics_doc` | 5 | Style |
| `clippy::cast_lossless` | 4 | Correctness |
| `clippy::used_underscore_binding` | 2 | Style |
| `clippy::similar_names` | 1 | Style |

---

## Per-crate breakdown

| Crate | Unique warnings |
|-------|----------------|
| `soroban-upgrade-manager` (lib + lib test) | ~65 |
| `admin-target` (lib + lib test) | ~15 |
| `triple-target` (lib + lib test) | ~7 |
| `example-target` (lib + lib test) | ~7 |
| `bad-target` (lib + lib test) | ~7 |
| `counter-target` (lib + lib test) | ~6 |
| `migration-target` (lib + lib test) | ~7 |

---

## Detailed findings — `soroban-upgrade-manager` only

The findings below cover only the core contract crate
(`contracts/upgrade-manager/`), which is what contributors are most likely
to change. Target-crate warnings follow the same patterns.

---

### 1. `clippy::doc_markdown` — missing backticks in doc comments

**Count:** ~20 in the core crate (79 across the workspace)

**Lint:** Items that look like code (function names, field names, numeric
literals) appear in doc comments without backtick delimiters.

**Example locations and suggestions:**

| File | Location | Current text | Suggested fix |
|------|----------|-------------|---------------|
| `lib.rs:12` | module doc | `**propose_upgrade**` | `` **`propose_upgrade`** `` |
| `lib.rs:19` | module doc | `update_config, transfer_admin` | `` `update_config`, `transfer_admin` `` |
| `governance.rs:446` | `finalize_voting` doc | `executable_at is set to` | `` `executable_at` is set to `` |
| `governance.rs:531` | `emit_initialized` doc | `lib.rs initialize()` | `` lib.rs `initialize()` `` |
| `governance.rs:539` | `emit_config_updated` doc | `"config_updated"` | `` "`config_updated`" `` |
| `governance.rs:547` | `emit_admin_transferred` doc | `"admin_transferred"` | `` "`admin_transferred`" `` |
| `governance.rs:563` | `invoke_upgrade` doc | `target.upgrade(new_wasm_hash)` | `` `target.upgrade(new_wasm_hash)` `` |
| `governance.rs:564` | `invoke_upgrade` doc | `execute()` | `` `execute()` `` |
| `timelock.rs:32` | `ledgers_until_executable` doc | `executable_at` | `` `executable_at` `` |
| `types.rs:34` | `INSTANCE_TTL_BUMP` doc | `518_400 ledgers` | `` `518_400` ledgers `` |
| `types.rs:38` | `PERSISTENT_TTL_BUMP` doc | `2_592_000 ledgers` | `` `2_592_000` ledgers `` |

**Recommendation:** **Fix.** These are low-effort, zero-risk doc-only changes.
Backtick-wrapping code items in doc comments follows Rust API Guidelines and
makes rustdoc render them as code spans, which is objectively clearer.

---

### 2. `clippy::needless_pass_by_value` — Soroban `Env` and `Address` passed by value

**Count:** ~38 in the core crate (58 across the workspace)

**Lint:** Arguments of types `Env`, `Address`, `String`, and `BytesN<N>` are
passed by value in many functions but could be taken by reference because the
function body does not consume (move) them.

**Key locations (core crate):**

| File | Location | Parameter |
|------|----------|-----------|
| `lib.rs:70` | `initialize` | `env: Env` |
| `lib.rs:71` | `initialize` | `admin: Address` |
| `lib.rs:119` | `update_config` | `env: Env` |
| `lib.rs:120` | `update_config` | `caller: Address` |
| `lib.rs:148` | `transfer_admin` | `env: Env`, `caller: Address`, `new_admin: Address` |
| `lib.rs:184` | `propose_upgrade` | `env: Env` |
| `lib.rs:225` | `vote` | `env: Env` |
| `lib.rs:243` | `delegate` | `env: Env` |
| `governance.rs:296` | `create_proposal` | `title: String` |
| `governance.rs:297` | `create_proposal` | `description: String` |

**Recommendation:** **Suppress with `#[allow(clippy::needless_pass_by_value)]`**
at the crate or function level. Soroban's `contractimpl` macro generates an ABI
wrapper that expects `Env` and all parameter types by value at the WASM boundary.
Taking `&Env` in the public contract functions is technically valid Rust, but
changing these signatures would diverge from the Soroban SDK idiom (every example
in the Soroban docs uses `env: Env` by value). Changing them risks confusing
contributors and may interact with the macro in unexpected ways. The governance
internal helpers (`create_proposal`, etc.) already take `&Env` correctly, so only
the `#[contractimpl]` public functions are affected.

---

### 3. `clippy::must_use_candidate` — read-only functions missing `#[must_use]`

**Count:** ~6 in the core crate (15 across the workspace)

**Lint:** Pure/read-only functions return a value that the caller could discard
silently. The lint suggests adding `#[must_use]` so the compiler warns if the
result is ignored.

**Key locations (core crate):**

| File | Location | Function |
|------|----------|----------|
| `lib.rs` (various) | `get_proposal`, `get_proposals`, `get_config`, `get_admin`, `time_until_executable` | returns `Result<_, Error>` |

**Recommendation:** **Consider fixing.** `#[must_use]` on the public query
functions (`get_proposal`, `get_config`, `get_admin`, etc.) is a genuine
improvement — ignoring their return value is almost certainly a bug. The
attribute costs nothing and makes the API safer for callers. For the
`#[contractimpl]` functions this requires verifying that the macro preserves
the attribute through its expansion; initial inspection of the Soroban SDK
indicates it does. Suppress on any function where the lint is a false positive
(e.g. functions called for side effects).

---

### 4. `clippy::cast_lossless` — `as u64` on `u32` values

**Count:** 4 (all in `governance.rs:475–476`)

**Lint:** Widening casts `u32 as u64` can be replaced with `u64::from(value)`,
which makes the intent explicit and future-proofs against accidental narrowing
if the type changes.

**Location:**
```rust
// governance.rs finalize_voting — threshold pass check
&& (proposal.yes_votes as u64 * 100)
    >= (total_votes as u64 * proposal.snap_threshold_pct as u64);
```

**Suggested fix:**
```rust
&& (u64::from(proposal.yes_votes) * 100)
    >= (u64::from(total_votes) * u64::from(proposal.snap_threshold_pct));
```

**Recommendation:** **Fix.** The `u64::from` form is unambiguous about intent
(widening, not truncating), zero runtime cost, and consistent with the
`clippy::cast_lossless` guidance. This is a correctness-adjacent style change:
it eliminates the possibility of a silent truncation if someone changes the
underlying types in the future.

---

### 5. `clippy::items_after_statements` — `let` bindings after `use`/`const` items

**Count:** 9 across the workspace (0 in core crate — all in `test.rs`)

**Lint:** Declaring items (struct, fn, use) after statements in a block is
confusing because items are always in scope from the start of the block, while
statements are ordered.

**Recommendation:** **Suppress with `#[allow(clippy::items_after_statements)]`**
in `test.rs`. Test modules frequently use locally-defined helper structs and
closures interleaved with test setup code. Requiring all items to precede all
statements in test helpers makes the tests harder to read, not easier.

---

### 6. `clippy::missing_panics_doc` — `# Panics` section absent

**Count:** 5 (0 in core crate — all in target crates)

**Lint:** A public function that may panic (e.g. via `unwrap()` or `expect()`)
is missing a `# Panics` doc section.

**Recommendation:** **Fix in target crates** where the panic is reachable in
production use. For test helpers that use `expect("...")`, the panic message is
already self-documenting and adding a `# Panics` section to test helper
functions adds noise without benefit — suppress with `#[allow]` there.

---

### 7. `clippy::similar_names` — `end` and `env` in `get_proposals`

**Count:** 1 (`lib.rs:353`)

**Lint:** The local binding `end` is considered too similar to the parameter
`env` by the pedantic lint.

**Recommendation:** **Suppress with `#[allow(clippy::similar_names)]`** on the
`get_proposals` function. The names are contextually distinct (`env` is the
Soroban environment, `end` is the exclusive upper bound of a pagination range).
Renaming `end` to something longer (e.g., `end_id`) would be accepted by clippy
but adds no clarity.

---

### 8. `clippy::used_underscore_binding` — using `_cid`

**Count:** 2 (in `test.rs`)

**Lint:** A variable prefixed with `_` (indicating "intentionally unused") is
actually used.

**Recommendation:** **Fix** by removing the underscore prefix from bindings that
are actually used (`_cid` → `cid`). This is a trivial rename in the test helpers
and aligns naming with intent.

---

## Summary verdict

| Lint | Recommendation | Effort |
|------|---------------|--------|
| `doc_markdown` | **Fix** (doc-only, zero risk) | Low |
| `needless_pass_by_value` | **Suppress** `#[allow]` on `#[contractimpl]` functions | Low |
| `must_use_candidate` | **Fix** on public query functions | Low |
| `cast_lossless` | **Fix** (4 casts in `finalize_voting`) | Low |
| `items_after_statements` | **Suppress** `#[allow]` in `test.rs` | Trivial |
| `missing_panics_doc` | **Fix** in target crates; suppress in test helpers | Low |
| `similar_names` | **Suppress** `#[allow]` on `get_proposals` | Trivial |
| `used_underscore_binding` | **Fix** (rename `_cid` → `cid` in tests) | Trivial |

No finding indicates a correctness bug that the current test suite would fail to
catch. The most valuable items to fix first are `doc_markdown` (purely additive
doc improvement) and `cast_lossless` (makes the widening intent of the threshold
arithmetic explicit).
