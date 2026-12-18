#!/usr/bin/env bash
# scripts/testnet_smoke_test.sh
#
# Smoke-test the full governance upgrade lifecycle on Stellar testnet.
#
# Automates the "How to reproduce this run" steps from README.md:
#   build → deploy manager → deploy target → initialize → propose → vote
#   → wait for voting period → finalize → wait for timelock → execute
#   → verify target version changed from 1 to 2.
#
# Usage:
#   bash scripts/testnet_smoke_test.sh [OPTIONS]
#
# Options:
#   --source  KEY    Stellar key name to fund and use as admin/proposer/voter
#                    (default: smoke_test_alice; created and funded automatically)
#   --network NET    Stellar network name (default: testnet)
#   --help           Show this help message and exit
#
# Prerequisites:
#   - stellar CLI v22+ installed and in PATH
#   - cargo / Rust toolchain installed (for building contracts)
#   - Internet access to reach Stellar testnet and Friendbot
#
# Example:
#   bash scripts/testnet_smoke_test.sh --source alice --network testnet

set -euo pipefail

# ---------------------------------------------------------------------------
# Load shared configuration from .env if present
# ---------------------------------------------------------------------------
source "$(dirname "$0")/common.sh"

# ---------------------------------------------------------------------------
# Help
# ---------------------------------------------------------------------------
show_help() {
    cat <<EOF
Usage: $(basename "$0") [OPTIONS]

Run a full governance upgrade lifecycle smoke-test on Stellar testnet.

Steps performed:
  1.  Build upgrade-manager and example-target v1 WASMs
  2.  Create and fund a testnet account (Friendbot)
  3.  Deploy the upgrade-manager contract
  4.  Deploy the example-target contract (v1)
  5.  Initialize the upgrade-manager
  6.  Verify target returns version 1
  7.  Build example-target v2 WASM and upload it
  8.  Propose an upgrade from v1 to v2
  9.  Vote YES on the proposal
  10. Wait for the voting period to end (~100 s for 20 ledgers)
  11. Finalize the proposal (expect: Queued)
  12. Wait for the timelock to expire (~100 s for 20 ledgers)
  13. Execute the upgrade
  14. Verify target returns version 2

Options:
  --source  KEY   Stellar key alias used as admin, proposer, and voter
                  (default: smoke_test_alice; created and funded automatically)
  --network NET   Stellar network name (default: testnet)
  --help          Show this help message and exit

Examples:
  # Fully automated — creates its own key
  bash scripts/testnet_smoke_test.sh

  # Use an existing funded key
  bash scripts/testnet_smoke_test.sh --source alice --network testnet
EOF
}

# ---------------------------------------------------------------------------
# Logging helpers
# ---------------------------------------------------------------------------
step() { echo ""; echo "▶ $*"; }
ok()   { echo "  ✓ $*"; }
fail() { echo "  ✗ FAILED: $*" >&2; exit 1; }

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
SOURCE_KEY="${SOURCE_KEY:-smoke_test_alice}"
NETWORK="${NETWORK:-testnet}"

while [[ $# -gt 0 ]]; do
    case "$1" in
        --help|-h)
            show_help
            exit 0
            ;;
        --source)
            SOURCE_KEY="$2"
            shift 2
            ;;
        --network)
            NETWORK="$2"
            shift 2
            ;;
        *)
            echo "ERROR: Unknown argument: $1" >&2
            echo "Run with --help for usage." >&2
            exit 1
            ;;
    esac
done

# ---------------------------------------------------------------------------
# Validate prerequisites
# ---------------------------------------------------------------------------
step "Checking prerequisites"
command -v stellar &>/dev/null || fail "'stellar' CLI not found in PATH. Install from https://github.com/stellar/stellar-cli"
command -v cargo   &>/dev/null || fail "'cargo' not found in PATH. Install Rust from https://rustup.rs/"
ok "stellar and cargo are available"

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ok "Repo root: $REPO_ROOT"

# ---------------------------------------------------------------------------
# Step 1: Add testnet network config (idempotent)
# ---------------------------------------------------------------------------
step "Step 1: Configuring '$NETWORK' network"
stellar network add "$NETWORK" \
    --rpc-url https://soroban-testnet.stellar.org \
    --network-passphrase "Test SDF Network ; September 2015" \
    2>/dev/null || true
ok "Network '$NETWORK' configured"

# ---------------------------------------------------------------------------
# Step 2: Build upgrade-manager and example-target v1
# ---------------------------------------------------------------------------
step "Step 2: Building upgrade-manager WASM"
cargo build --release --target wasm32v1-none \
    --manifest-path "$REPO_ROOT/contracts/upgrade-manager/Cargo.toml" \
    2>&1 | tail -5
ok "upgrade-manager built"

step "Step 3: Building example-target v1 WASM"
cargo build --release --target wasm32v1-none \
    --manifest-path "$REPO_ROOT/contracts/example-target/Cargo.toml" \
    2>&1 | tail -5
ok "example-target v1 built"

MANAGER_WASM="$REPO_ROOT/target/wasm32v1-none/release/soroban_upgrade_manager.wasm"
TARGET_V1_WASM="$REPO_ROOT/target/wasm32v1-none/release/example_target.wasm"

[[ -f "$MANAGER_WASM" ]]   || fail "Manager WASM not found at $MANAGER_WASM"
[[ -f "$TARGET_V1_WASM" ]] || fail "Target v1 WASM not found at $TARGET_V1_WASM"

# ---------------------------------------------------------------------------
# Step 4: Create and fund account
# ---------------------------------------------------------------------------
step "Step 4: Generating and funding account '$SOURCE_KEY'"
# generate is a no-op if the key already exists
stellar keys generate "$SOURCE_KEY" --network "$NETWORK" 2>/dev/null || true
stellar keys fund "$SOURCE_KEY" --network "$NETWORK" 2>/dev/null || true
ok "Account '$SOURCE_KEY' ready"

# ---------------------------------------------------------------------------
# Step 5: Deploy upgrade-manager
# ---------------------------------------------------------------------------
step "Step 5: Deploying upgrade-manager"
MANAGER_ID=$(stellar contract deploy \
    --wasm "$MANAGER_WASM" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK")
[[ -n "$MANAGER_ID" ]] || fail "Failed to deploy upgrade-manager (empty contract ID)"
ok "Manager deployed: $MANAGER_ID"

# ---------------------------------------------------------------------------
# Step 6: Deploy example-target v1
# ---------------------------------------------------------------------------
step "Step 6: Deploying example-target v1"
TARGET_ID=$(stellar contract deploy \
    --wasm "$TARGET_V1_WASM" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK" \
    -- --manager "$MANAGER_ID")
[[ -n "$TARGET_ID" ]] || fail "Failed to deploy example-target (empty contract ID)"
ok "Target deployed: $TARGET_ID"

# ---------------------------------------------------------------------------
# Step 7: Initialize upgrade-manager
# ---------------------------------------------------------------------------
step "Step 7: Initializing upgrade-manager (voting_period=20, timelock_delay=20, quorum=1, threshold=51)"
stellar contract invoke \
    --id "$MANAGER_ID" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK" \
    -- initialize \
    --admin "$SOURCE_KEY" \
    --voting_period 20 \
    --timelock_delay 20 \
    --quorum 1 \
    --approval_threshold_pct 51
ok "Manager initialized"

# ---------------------------------------------------------------------------
# Step 8: Verify target is v1
# ---------------------------------------------------------------------------
step "Step 8: Verifying target version is 1"
VERSION=$(stellar contract invoke \
    --id "$TARGET_ID" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK" \
    -- version)
VERSION="${VERSION//\"/}"  # strip surrounding quotes if present
[[ "$VERSION" == "1" ]] || fail "Expected version 1 before upgrade, got '$VERSION'"
ok "Target version = $VERSION ✓"

# ---------------------------------------------------------------------------
# Step 9: Build v2 and upload
# ---------------------------------------------------------------------------
step "Step 9: Building example-target v2 WASM"
cargo build --release --target wasm32v1-none \
    --manifest-path "$REPO_ROOT/contracts/example-target/Cargo.toml" \
    --features v2 \
    2>&1 | tail -5
ok "example-target v2 built"

TARGET_V2_WASM="$REPO_ROOT/target/wasm32v1-none/release/example_target.wasm"
[[ -f "$TARGET_V2_WASM" ]] || fail "Target v2 WASM not found at $TARGET_V2_WASM"

step "Step 10: Uploading v2 WASM and recording hash"
V2_HASH=$(stellar contract upload \
    --wasm "$TARGET_V2_WASM" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK")
[[ -n "$V2_HASH" ]] || fail "Failed to upload v2 WASM (empty hash)"
ok "v2 WASM hash: $V2_HASH"

# ---------------------------------------------------------------------------
# Step 11: Propose upgrade
# ---------------------------------------------------------------------------
step "Step 11: Proposing upgrade from v1 to v2"
stellar contract invoke \
    --id "$MANAGER_ID" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK" \
    -- propose_upgrade \
    --proposer "$SOURCE_KEY" \
    --target "$TARGET_ID" \
    --new_wasm_hash "$V2_HASH" \
    --description "smoke-test: upgrade example-target from v1 to v2"
ok "Proposal created (proposal_id = 0)"

# ---------------------------------------------------------------------------
# Step 12: Vote YES
# ---------------------------------------------------------------------------
step "Step 12: Voting YES on proposal 0"
stellar contract invoke \
    --id "$MANAGER_ID" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK" \
    -- vote \
    --voter "$SOURCE_KEY" \
    --proposal_id 0 \
    --approve true
ok "Vote cast: YES"

# ---------------------------------------------------------------------------
# Step 13: Wait for voting period (20 ledgers ≈ 100 s)
# ---------------------------------------------------------------------------
WAIT_SECS=110
step "Step 13: Waiting ${WAIT_SECS}s for voting period to end (20 ledgers @ ~5 s/ledger)"
sleep "$WAIT_SECS"
ok "Voting period should have ended"

# ---------------------------------------------------------------------------
# Step 14: Finalize
# ---------------------------------------------------------------------------
step "Step 14: Finalizing proposal 0"
FINALIZE_RESULT=$(stellar contract invoke \
    --id "$MANAGER_ID" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK" \
    -- finalize \
    --proposal_id 0)
ok "Finalize result: $FINALIZE_RESULT"
# Accept both "Queued" and "\"Queued\"" (CLI may add quotes)
if [[ "$FINALIZE_RESULT" != *"Queued"* ]]; then
    fail "Expected Queued after finalize, got '$FINALIZE_RESULT'"
fi
ok "Proposal is Queued ✓"

# ---------------------------------------------------------------------------
# Step 15: Wait for timelock (20 ledgers ≈ 100 s)
# ---------------------------------------------------------------------------
step "Step 15: Waiting ${WAIT_SECS}s for timelock to expire (20 ledgers @ ~5 s/ledger)"
sleep "$WAIT_SECS"
ok "Timelock should have expired"

# ---------------------------------------------------------------------------
# Step 16: Execute
# ---------------------------------------------------------------------------
step "Step 16: Executing upgrade"
stellar contract invoke \
    --id "$MANAGER_ID" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK" \
    -- execute \
    --proposal_id 0
ok "Execute call succeeded"

# ---------------------------------------------------------------------------
# Step 17: Verify version changed to 2
# ---------------------------------------------------------------------------
step "Step 17: Verifying target version is now 2"
VERSION=$(stellar contract invoke \
    --id "$TARGET_ID" \
    --source "$SOURCE_KEY" \
    --network "$NETWORK" \
    -- version)
VERSION="${VERSION//\"/}"
[[ "$VERSION" == "2" ]] || fail "Expected version 2 after upgrade, got '$VERSION'"
ok "Target version = $VERSION ✓"

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
cat <<EOF

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Smoke test PASSED
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Network         : $NETWORK
  Source key      : $SOURCE_KEY
  Manager ID      : $MANAGER_ID
  Target ID       : $TARGET_ID
  v2 WASM hash    : $V2_HASH
  Final version   : $VERSION
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
EOF
