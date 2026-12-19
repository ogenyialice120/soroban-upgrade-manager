# Dependency Policy

This document describes how dependency changes are evaluated, reviewed, and
approved in this repository.

---

## Current dependencies

**Runtime dependency:**

| Crate | Version | Maintainer | License |
|-------|---------|------------|---------|
| `soroban-sdk` | `22.0.11` | Stellar Development Foundation | Apache-2.0 |

`soroban-sdk` is the only runtime dependency. It is maintained by the Stellar
team, has no known CVEs, and meets all criteria below.

**Dev dependencies:**

| Crate | Version | Purpose |
|-------|---------|---------|
| `soroban-sdk` (testutils feature) | `22.0.11` | Test environment and mock host |
| `example-target` | workspace | Integration test fixture |
| `sha2` | `0.10.9` | Fixture SHA-256 verification in tests |

Dev dependencies are held to the same criteria as runtime dependencies.

---

## Criteria for adding a new dependency

A dependency may be added only if it meets **all** of the following:

1. **Actively maintained.** The crate has had at least one release in the past
   18 months, or is a foundational crate with a clear maintenance commitment
   (e.g., maintained by a major organisation). Check the crate's repository
   and crates.io page for recent activity.

2. **No known CVEs.** Run `cargo audit` before opening the PR. The audit must
   pass with zero vulnerabilities for the new crate and its transitive
   dependencies.

3. **Minimal transitive dependencies.** Prefer crates with few or no
   transitive dependencies. If a dependency brings in a large dependency tree,
   the PR description must justify the trade-off.

4. **MIT or Apache-2.0 license** (or both). Dual MIT/Apache-2.0 is the Rust
   ecosystem standard and is compatible with this repository's Apache-2.0
   license. Any other license requires explicit maintainer approval.

5. **Justified need.** The PR description must explain what the dependency
   does, why it is needed, and why the need cannot be met by the standard
   library or an existing dependency.

---

## Review process

All dependency changes (additions, removals, and version bumps) are reviewed
by a maintainer before merge.

**When opening a PR that changes a dependency:**

1. Add the dependency to `Cargo.toml` and run `cargo update` to update
   `Cargo.lock`.
2. Run `cargo audit` and include the output (or a summary) in the PR
   description.
3. State the crate's license, last release date, and the reason it is needed.
4. If the crate adds transitive dependencies, list them and confirm they also
   pass `cargo audit`.

The maintainer will review the PR description and check the crate on
[crates.io](https://crates.io) before approving.

---

## How to check

### Check for known CVEs

```bash
cargo install cargo-audit   # first time only
cargo audit
```

`cargo audit` queries the [RustSec Advisory Database](https://rustsec.org) and
reports any crates in the dependency tree with known vulnerabilities.

### Inspect a crate on crates.io

Go to `https://crates.io/crates/<crate-name>` and check:

- **Recent downloads and releases** — signals active maintenance.
- **Repository link** — verify it points to an active repository with recent
  commits or a clear long-term-support statement.
- **License** — confirm MIT and/or Apache-2.0.
- **Dependencies** — review the crate's own dependency list.

---

## Automated enforcement (planned)

A `cargo-deny` or `cargo-audit` CI step is tracked in the issue tracker
(cargo-deny/cargo-audit CI tracking issue). Until that step exists, the checks
above must be run manually and the results included in the PR description.

Once CI enforcement is in place, a PR that introduces a dependency failing the
audit will be blocked automatically.

---

## Removal and version bumps

- **Removing a dependency** requires a PR with a brief explanation of why it
  is no longer needed. No audit output is required.
- **Bumping a version** requires running `cargo audit` after the bump and
  including the result in the PR description.
