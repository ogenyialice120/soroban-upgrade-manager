#!/usr/bin/env bash
# scripts/build_fixtures.sh
#
# Build the v1 and v2 WASM binaries for example-target and write them
# to contracts/upgrade-manager/tests/fixtures/.
#
# Usage:
#   bash scripts/build_fixtures.sh [--help]
#
# Arguments:
#   --help    Show this help message and exit
#
# Example:
#   bash scripts/build_fixtures.sh
#
# To regenerate committed fixtures after changing example-target source:
#   bash scripts/build_fixtures.sh
#   git add contracts/upgrade-manager/tests/fixtures/
#   git commit -m "chore: regenerate example-target fixture WASMs"
#
# TOOLCHAIN:
# The WASMs are built with the toolchain pinned in rust-toolchain.toml
# (1.88.0), matching the toolchain used for the rest of the workspace.
# This version is used to keep builds consistent with the pinned toolchain;
# no compatibility claim is made beyond that.
#
# NOTE: The committed fixtures were not verified to upload in the test host.
#
# NOTE: CI does not rebuild fixtures. It only verifies that the committed
# fixtures match SHA256SUMS. Rebuilding on another machine may produce
# different bytes (build paths are embedded), so a checksum match is the
# only check performed in CI.

set -euo pipefail

<<<<<<< HEAD
RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'
if [[ ! -t 1 ]]; then RED=''; GREEN=''; NC=''; fi

trap 'printf "%bError on line %s%b\n" "${RED}" "${LINENO}" "${NC}" >&2' ERR

# ---------------------------------------------------------------------------
# Prerequisite checks
# ---------------------------------------------------------------------------

if ! command -v cargo &>/dev/null; then
    printf '%bError: cargo not found. Install Rust from https://rustup.rs/%b\n' "${RED}" "${NC}" >&2
    exit 1
fi
=======
# ---------------------------------------------------------------------------
# Help
# ---------------------------------------------------------------------------
show_help() {
    cat <<EOF
Usage: $(basename "$0") [--help]

Build v1 and v2 WASM fixtures for the example-target contract and write
them to contracts/upgrade-manager/tests/fixtures/.

Also regenerates the SHA256SUMS file used by CI drift detection.

Arguments:
  --help    Show this help message and exit

Toolchain:
  Requires Rust 1.88.0 and the wasm32v1-none target.
  The script installs them automatically via rustup if needed.

Example:
  # Build and commit updated fixtures
  bash scripts/build_fixtures.sh
  git add contracts/upgrade-manager/tests/fixtures/
  git commit -m "chore: regenerate example-target fixture WASMs"
EOF
}

# Parse --help before anything else
for arg in "$@"; do
    if [[ "$arg" == "--help" || "$arg" == "-h" ]]; then
        show_help
        exit 0
    fi
done
>>>>>>> f3f5e9cc0974b4866040ec928874d080c464659e

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURE_DIR="$REPO_ROOT/contracts/upgrade-manager/tests/fixtures"
MANIFEST="$REPO_ROOT/contracts/example-target/Cargo.toml"
TOOLCHAIN="+1.88.0"

if [[ ! -f "$MANIFEST" ]]; then
    printf '%bError: Cargo.toml not found at expected path: %s%b\n' "${RED}" "$MANIFEST" "${NC}" >&2
    exit 1
fi

printf '[build_fixtures] Repo root:    %s\n' "$REPO_ROOT"
printf '[build_fixtures] Fixture dir:  %s\n' "$FIXTURE_DIR"
printf '[build_fixtures] Toolchain:    %s\n' "$TOOLCHAIN"

# Check that the manifest exists before attempting to build
if [[ ! -f "$MANIFEST" ]]; then
    printf '%bError: Cargo.toml not found at expected path: %s%b\n' "${RED}" "$MANIFEST" "${NC}" >&2
    exit 1
fi

# Ensure the toolchain and wasm32 target are available.
rustup install 1.88.0 2>/dev/null || true
rustup target add wasm32v1-none --toolchain 1.88.0 2>/dev/null || true

mkdir -p "$FIXTURE_DIR"

# ---- v1 ----
printf '[build_fixtures] Building v1 ...\n'
cargo "$TOOLCHAIN" build \
  --manifest-path "$MANIFEST" \
  --target wasm32v1-none \
  --release \
  2>&1

cp "$REPO_ROOT/target/wasm32v1-none/release/example_target.wasm" \
   "$FIXTURE_DIR/target_v1.wasm"
printf '[build_fixtures] Wrote target_v1.wasm\n'

# ---- v2 (--features v2) ----
printf '[build_fixtures] Building v2 ...\n'
cargo "$TOOLCHAIN" build \
  --manifest-path "$MANIFEST" \
  --target wasm32v1-none \
  --release \
  --features v2 \
  2>&1

cp "$REPO_ROOT/target/wasm32v1-none/release/example_target.wasm" \
   "$FIXTURE_DIR/target_v2.wasm"
printf '[build_fixtures] Wrote target_v2.wasm\n'

# ---- SHA256SUMS ----
cd "$FIXTURE_DIR"
sha256sum target_v1.wasm target_v2.wasm > SHA256SUMS
printf '[build_fixtures] Wrote SHA256SUMS:\n'
cat SHA256SUMS

printf '%b[build_fixtures] Done.%b\n' "${GREEN}" "${NC}"
