# scripts/

Helper scripts for building, testing, and validating the Soroban Upgrade Manager repository.

## Table of contents

- [build\_fixtures.sh](#build_fixturessh)
- [check\_claims.sh](#check_claimssh)

---

## build_fixtures.sh

**Purpose:** Builds the `example-target` contract as two WASM binaries — `target_v1.wasm` (version 1) and `target_v2.wasm` (version 2) — and writes them to `contracts/upgrade-manager/tests/fixtures/`. Also generates a `SHA256SUMS` file for drift detection.

The committed fixtures are used by the test suite and by CI's checksum verification step. CI does **not** rebuild fixtures; it only verifies the committed files match `SHA256SUMS`.

**Prerequisites:**

- Rust toolchain `1.88.0` with the `wasm32v1-none` target:
  ```bash
  rustup install 1.88.0
  rustup target add wasm32v1-none --toolchain 1.88.0
  ```

**Usage (from repo root):**

```bash
bash scripts/build_fixtures.sh
```

**What it does:**

1. Installs Rust `1.88.0` and the `wasm32v1-none` target if not already present.
2. Builds `example-target` without features → `contracts/upgrade-manager/tests/fixtures/target_v1.wasm`.
3. Builds `example-target` with `--features v2` → `contracts/upgrade-manager/tests/fixtures/target_v2.wasm`.
4. Writes `SHA256SUMS` with the checksums of both WASM files.

**When to run:**

Run this script and commit the results when you change `contracts/example-target/src/lib.rs` or its `Cargo.toml`:

```bash
bash scripts/build_fixtures.sh
git add contracts/upgrade-manager/tests/fixtures/
git commit -m "chore: regenerate example-target fixture WASMs"
```

**Arguments / flags:** None. The script takes no arguments.

**Example output:**

```
[build_fixtures] Repo root:    /path/to/soroban-upgrade-manager
[build_fixtures] Fixture dir:  .../tests/fixtures
[build_fixtures] Toolchain:    +1.88.0
[build_fixtures] Building v1 ...
[build_fixtures] Wrote target_v1.wasm
[build_fixtures] Building v2 ...
[build_fixtures] Wrote target_v2.wasm
[build_fixtures] Wrote SHA256SUMS:
<sha256>  target_v1.wasm
<sha256>  target_v2.wasm
[build_fixtures] Done.
```

**Cross-references:** [`docs/fixture-build.md`](../docs/fixture-build.md) explains the fixture strategy and the wasmi compatibility constraint.

---

## check_claims.sh

**Purpose:** Validates `docs/claims-audit.md` against the test suite in `contracts/upgrade-manager/src/test.rs`. Ensures that every VERIFIED claim references a test function that actually exists, and that every row has a valid status.

This script is also run in CI (`.github/workflows/ci.yml`) to prevent claims from going stale.

**Usage (from repo root):**

```bash
bash scripts/check_claims.sh
```

**What it checks:**

1. Every row with status `VERIFIED` has at least one test function name in backticks.
2. Every named test function exists as `fn <name>` in `test.rs` (whole-word match).
3. Every row status is one of `VERIFIED`, `REWORDED`, or `REMOVED`.
4. `VERIFIED` rows whose test column is `N/A` are reported as errors.

**Arguments / flags:** None. The script takes no arguments.

**Exit codes:**

| Code | Meaning |
|------|---------|
| `0`  | All checks passed |
| `1`  | One or more checks failed; error details are printed to stdout |

**Example — passing:**

```
OK: All claims audit checks passed.
```

**Example — failing:**

```
ERROR: Test function 'test_does_not_exist' not found in test.rs

FAILED: 1 error(s) found in claims audit.
```

**When to run:**

Run after editing `docs/claims-audit.md` or after renaming/removing test functions:

```bash
bash scripts/check_claims.sh
```

**Cross-references:** [`docs/claims-audit.md`](../docs/claims-audit.md) contains the audit table that this script validates. [`docs/check-claims-explanation.md`](../docs/check-claims-explanation.md) describes the rationale for the claims audit.
