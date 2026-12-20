#!/usr/bin/env bash
# scripts/check_all.sh
#
# Mirror the GitHub Actions CI pipeline (.github/workflows/ci.yml) locally.
# Runs every check in the same order as CI and prints a pass/fail summary.
#
# Usage (from repo root):
#   bash scripts/check_all.sh
#
# Checks performed (same order as ci.yml):
#   1. cargo fmt --all -- --check
#   2. cargo clippy --workspace --all-targets -- -D warnings
#   3. cargo build --workspace
#   4. cargo test --workspace
#   5. cargo build --target wasm32v1-none --release \
#        --manifest-path contracts/upgrade-manager/Cargo.toml
#   6. bash scripts/check_claims.sh
#   7. fixture checksum verification (sha256sum -c SHA256SUMS)
#
# Exit codes:
#   0 — every check passed
#   1 — one or more checks failed

set -euo pipefail

PROGRAM_NAME="check_all.sh"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURE_DIR="$REPO_ROOT/contracts/upgrade-manager/tests/fixtures"

usage() {
    cat <<'EOF'
Usage: check_all.sh [-h|--help]

Run the full CI pipeline locally, in the same order as
.github/workflows/ci.yml:

  1. cargo fmt --all -- --check
  2. cargo clippy --workspace --all-targets -- -D warnings
  3. cargo build --workspace
  4. cargo test --workspace
  5. wasm release build of contracts/upgrade-manager
  6. scripts/check_claims.sh (claims audit validation)
  7. sha256sum -c of the committed fixture WASMs

A summary line per check is printed as the run progresses, and a final
pass/fail table at the end. Exits 0 only if every check passes.

Options:
  -h, --help   Show this help and exit.
EOF
}

case "${1:-}" in
    -h|--help)
        usage
        exit 0
        ;;
    "")
        ;;
    *)
        echo "ERROR [$PROGRAM_NAME]: unknown argument: $1" >&2
        usage >&2
        exit 2
        ;;
esac

command -v cargo >/dev/null 2>&1 || {
    echo "ERROR [$PROGRAM_NAME]: cargo not found; install Rust from https://rustup.rs/" >&2
    exit 1
}

# The wasm build step needs the wasm32v1-none target; add it best-effort
# (mirrors scripts/build_fixtures.sh) so a fresh checkout does not fail late.
rustup target add wasm32v1-none >/dev/null 2>&1 || true

PASSED=()
FAILED=()

# Each step below is invoked as an `if` condition, so `set -e` is suspended
# inside the function body and a failing check is recorded instead of
# aborting the run.

step_fmt() {
    cargo fmt --all -- --check
}

step_clippy() {
    cargo clippy --workspace --all-targets -- -D warnings
}

step_build() {
    cargo build --workspace
}

step_test() {
    cargo test --workspace
}

step_wasm_build() {
    cargo build --target wasm32v1-none --release \
        --manifest-path "$REPO_ROOT/contracts/upgrade-manager/Cargo.toml"
}

step_claims() {
    bash "$REPO_ROOT/scripts/check_claims.sh"
}

step_fixtures() {
    (cd "$FIXTURE_DIR" && sha256sum -c SHA256SUMS)
}

run_step() {
    local label="$1"
    local func="$2"
    echo ""
    echo "==> $label"
    if "$func"; then
        PASSED+=("$label")
        echo "<== PASS: $label"
    else
        FAILED+=("$label")
        echo "<== FAIL: $label"
    fi
}

echo "[$PROGRAM_NAME] Repo root: $REPO_ROOT"
echo "[$PROGRAM_NAME] Running all CI checks locally..."

run_step "cargo fmt --check" step_fmt
run_step "cargo clippy -D warnings" step_clippy
run_step "cargo build (native)" step_build
run_step "cargo test" step_test
run_step "cargo build (wasm release)" step_wasm_build
run_step "check_claims.sh" step_claims
run_step "fixture SHA256SUMS" step_fixtures

echo ""
echo "==================== SUMMARY ===================="
for label in "${PASSED[@]}"; do
    printf 'PASS  %s\n' "$label"
done
if [[ ${#FAILED[@]} -gt 0 ]]; then
    for label in "${FAILED[@]}"; do
        printf 'FAIL  %s\n' "$label"
    done
    echo "================================================="
    echo "FAILED: ${#FAILED[@]} check(s) did not pass."
    exit 1
fi
echo "================================================="
echo "OK: all ${#PASSED[@]} checks passed."
