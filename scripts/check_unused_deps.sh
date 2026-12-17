#!/usr/bin/env bash
# check_unused_deps.sh — check for unused dependencies using cargo-machete
#
# Usage:
#   bash scripts/check_unused_deps.sh
#
# Requirements:
#   cargo-machete must be installed. Install it with:
#     cargo install cargo-machete
#
# cargo-machete works on stable Rust and scans Cargo.toml files for declared
# dependencies that are never referenced in the crate's source files. It is
# faster and simpler than cargo-udeps (which requires nightly).
#
# The script exits with a non-zero status if any unused dependencies are found,
# which causes CI to fail.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "==> Checking for unused dependencies with cargo-machete..."

if ! command -v cargo-machete &>/dev/null; then
  echo ""
  echo "ERROR: cargo-machete is not installed."
  echo "Install it with:  cargo install cargo-machete"
  echo "Then re-run this script."
  exit 1
fi

cargo machete

echo ""
echo "==> No unused dependencies found."
