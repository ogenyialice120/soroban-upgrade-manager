# Dependency Review Policy

This document describes how the project evaluates new dependencies before they
are added, who is responsible for reviewing them, and what tooling to use.

---

## Current dependencies

### Runtime

| Crate | Version | Maintainer | License |
|-------|---------|-----------|---------|
| `soroban-sdk` | 22.0.11 | Stellar Development Foundation | Apache-2.0 |

`soroban-sdk` is the only runtime dependency. It is maintained by the Stellar
team, has no known CVEs, and is a required foundation for any Soroban contract.

### Dev-only

| Crate | Used for |
|-------|---------|
| `soroban-sdk` (with `testutils` feature) | Test harness and mock environment |
| `example-target` (workspace member) | Fixture contract for upgrade tests |
| `sha2` | SHA-256 checksum verification in tests |

Dev-only dependencies are held to the same evaluation criteria as runtime
dependencies. They affect contributor security (supply-chain risk during `cargo
test`) even though they do not ship in the WASM artifact.

---

## Criteria for adding a new dependency

Before proposing a new dependency in a PR, verify all five criteria:

1. **Actively maintained** — the crate has had a release or meaningful commit
   activity within the past 12 months. Check the crate's repository and
   crates.io "last updated" date.

2. **No known CVEs** — run `cargo audit` (see below) and confirm the crate and
   all its transitive dependencies have no reported advisories.

3. **Minimal transitive dependencies** — prefer crates with few or no
   transitive dependencies. Each transitive dependency is an additional audit
   surface. Run `cargo tree -p <crate>` to inspect the full dependency subtree.

4. **MIT or Apache-2.0 license** — the crate must be licensed under MIT,
   Apache-2.0, or a dual MIT/Apache-2.0 license. Other licenses require explicit
   maintainer approval before the PR can be merged.

5. **Justified need** — the dependency must solve a problem that cannot be
   addressed with existing dependencies or a small amount of inline code. State
   the justification clearly in the PR description.

---

## Who reviews dependency changes

The **project maintainer** reviews all dependency additions and version bumps.
No dependency change merges without maintainer approval, regardless of how
small the change appears in `Cargo.toml`.

For security-sensitive changes (e.g. cryptography crates, network clients),
a second reviewer is strongly recommended before merging.

---

## How to check a new dependency

### 1. Run `cargo audit`

[`cargo-audit`](https://crates.io/crates/cargo-audit) checks `Cargo.lock`
against the [RustSec Advisory Database](https://rustsec.org/).

```bash
# Install once
cargo install cargo-audit

# Run from the repo root
cargo audit
```

A clean run prints `No vulnerabilities found`. If advisories are reported,
do not add the dependency until they are resolved or explicitly acknowledged
with a documented rationale.

Include the `cargo audit` output in the PR description when adding or bumping
a dependency.

### 2. Inspect the crate on crates.io

Visit `https://crates.io/crates/<name>` and check:

- **Last updated** — confirms active maintenance.
- **Downloads** — high download counts suggest the crate is widely used and
  scrutinised by the community.
- **Repository link** — verify the source repository is accessible and not
  archived.
- **License** — confirm MIT or Apache-2.0.
- **Dependencies tab** — scan for unexpected transitive dependencies.

### 3. Check the dependency tree

```bash
cargo tree -p <crate-name>
```

Review the full subtree for unfamiliar or heavyweight crates.

---

## Planned CI enforcement

Automated dependency auditing via
[`cargo-deny`](https://github.com/EmbarkStudios/cargo-deny) or `cargo audit`
in CI is tracked as a future improvement. Until that is in place, the manual
steps above are required for every dependency change.

---

## Version bumps

Bumping an existing dependency to a new version follows the same process as
adding a new one: run `cargo audit`, check the crate's changelog for breaking
changes or newly introduced dependencies, and document the rationale in the PR.

## Removing a dependency

When removing a dependency, verify that no other workspace member still depends
on it, then delete the entry from `Cargo.toml` and run `cargo update` to prune
`Cargo.lock`. Note the removal in the PR description and in `_CHANGELOG.md`.
