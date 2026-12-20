<!-- Release notes template for the Soroban Upgrade Manager.

Rendered by .github/workflows/release.yml on every `v*` tag push. The
workflow substitutes these placeholders before publishing:

  __TAG__    -> the tag name (e.g. v1.2.0)
  __SHA256__ -> SHA-256 of target/wasm32v1-none/release/soroban_upgrade_manager.wasm
  __REPO__   -> <owner>/<repo> of this repository
  __RUN__    -> the workflow run URL

Keep the artifact names and paths below in sync with the release workflow
(`target/wasm32v1-none/release/soroban_upgrade_manager.wasm` and its
`.sha256` sidecar file). -->

# Soroban Upgrade Manager — __TAG__

A governance + timelock layer for upgrading other Soroban contracts'
WASM. This release ships the built contract artifact alongside these notes.

## Version

- **Release tag:** __TAG__
- **Artifact:** `soroban_upgrade_manager.wasm` (built from this tag with the pinned Rust toolchain, `wasm32v1-none` target, release profile)
- **Attached checksum file:** `soroban_upgrade_manager.wasm.sha256`

## Build artifact

| File | Path in repo build | SHA-256 |
|---|---|---|
| `soroban_upgrade_manager.wasm` | `target/wasm32v1-none/release/soroban_upgrade_manager.wasm` | `__SHA256__` |

Both `soroban_upgrade_manager.wasm` and `soroban_upgrade_manager.wasm.sha256`
are attached to this release. The `.sha256` file contains the bare hex digest
shown above.

### Verify the artifact

```bash
sha256sum soroban_upgrade_manager.wasm
# must print: __SHA256__
cat soroban_upgrade_manager.wasm.sha256
# must print: __SHA256__
```

If the digests differ, do not deploy the artifact; download it again or build
it yourself from the tagged commit:

```bash
git clone --branch __TAG__ https://github.com/__REPO__.git
cd soroban-upgrade-manager
cargo build --target wasm32v1-none --release --manifest-path contracts/upgrade-manager/Cargo.toml
sha256sum target/wasm32v1-none/release/soroban_upgrade_manager.wasm
```

Note: a locally built WASM may hash differently from the released one
(build paths/toolchain differences), but it must behave identically.

## Deploy

Deploy the manager with the Stellar CLI:

```bash
stellar contract deploy \
  --wasm soroban_upgrade_manager.wasm \
  --source <ADMIN_KEY> \
  --network <NETWORK>
```

Then initialize governance parameters before any proposal is created:

```bash
stellar contract invoke \
  --id <MANAGER_ID> \
  --source <ADMIN_KEY> \
  --network <NETWORK> \
  -- initialize \
  --admin <ADMIN_ADDRESS> \
  --voting_period 17280 \
  --timelock_delay 17280 \
  --quorum 3 \
  --approval_threshold_pct 51
```

The full propose → vote → finalize → execute lifecycle is documented in the
walkthrough linked below.

## Breaking changes

None in this release.

<!-- When a release changes the public API, storage layout, or configuration,
     replace the line above with one bullet per change, e.g.:
     - `initialize()` now requires `<FIELD>`; existing deployments must <ACTION>.
     - Storage key `<KEY>` was renamed; see the migration notes below. -->

## Migration notes

No migration is required for this release.

<!-- When storage keys or the WASM interface change, describe the exact steps:
     1. Which contracts are affected.
     2. What must be migrated before/after the WASM swap (see
        docs/storage-layout.md — migrate in the old contract's `upgrade()`
        before `update_current_contract_wasm`).
     3. Any config re-initialization or re-proposal needed. -->

## Documentation

- [Usage and configuration reference](https://github.com/__REPO__/blob/__TAG__/README.md)
- [Deployment walkthrough (propose → vote → finalize → execute)](https://github.com/__REPO__/blob/__TAG__/docs/walkthrough.md)
- [Storage layout and upgrade-time migration guide](https://github.com/__REPO__/blob/__TAG__/docs/storage-layout.md)
- [Choosing governance parameters](https://github.com/__REPO__/blob/__TAG__/docs/choosing-parameters.md)
- [Error troubleshooting](https://github.com/__REPO__/blob/__TAG__/docs/error-troubleshooting.md)

## Build provenance

- Built by workflow run: __RUN__
- Automated change listing follows these notes (generated release notes are
  appended below this template's content).
