#!/usr/bin/env bash
# scripts/deploy.sh
#
# Thin wrapper around `stellar contract deploy` for the upgrade manager and
# for target contracts whose constructor takes the manager's contract ID.
#
# Manager (no constructor arguments):
#   bash scripts/deploy.sh --source alice --network testnet \
#     --wasm target/wasm32v1-none/release/soroban_upgrade_manager.wasm
#
# Target (constructor receives --manager <manager contract ID>):
#   bash scripts/deploy.sh --source alice --network testnet \
#     --wasm target/wasm32v1-none/release/example_target.wasm \
#     --manager <manager contract ID>
#
# Requires the Stellar CLI (v22+). Build the WASMs first, e.g.:
#   cargo build --target wasm32v1-none --release \
#     --manifest-path contracts/upgrade-manager/Cargo.toml
#
# The deployed contract ID is printed to stdout (and only the ID is echoed by
# the wrapper), so it can be captured with:
#   CONTRACT_ID=$(bash scripts/deploy.sh --source alice --wasm <path>)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

NETWORK="testnet"
SOURCE=""
WASM=""
MANAGER=""

usage() {
    cat <<'USAGE'
Usage: bash scripts/deploy.sh --source <key> --wasm <path> [options]

Deploys a contract WASM with the Stellar CLI and prints the new contract ID.

Options:
  --network <network>   Stellar CLI network name (default: testnet). Configure
                        networks beforehand with `stellar network add`.
  --source <key>        Required. Name of the funded key/account to sign the
                        deploy, e.g. `alice` (see `stellar keys generate`).
  --wasm <path>         Required. Path to the contract WASM to deploy. Relative
                        paths are resolved against the repository root.
  --manager <id>        Optional. Contract ID of the upgrade manager. When set,
                        the deploy passes `-- --manager <id>` so the target
                        contract's constructor stores the manager address
                        (used by example-target and counter-target).
  -h, --help            Show this help text.

Examples:
  # Deploy the upgrade manager
  bash scripts/deploy.sh --source alice --network testnet \
    --wasm target/wasm32v1-none/release/soroban_upgrade_manager.wasm

  # Deploy example-target, wiring it to the manager above
  bash scripts/deploy.sh --source alice --network testnet \
    --wasm target/wasm32v1-none/release/example_target.wasm \
    --manager <manager contract ID>
USAGE
}

log() {
    echo "[deploy] $*" >&2
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --network)
            [[ $# -ge 2 ]] || { echo "error: --network requires a value" >&2; exit 1; }
            NETWORK="$2"; shift 2 ;;
        --source)
            [[ $# -ge 2 ]] || { echo "error: --source requires a value" >&2; exit 1; }
            SOURCE="$2"; shift 2 ;;
        --wasm)
            [[ $# -ge 2 ]] || { echo "error: --wasm requires a value" >&2; exit 1; }
            WASM="$2"; shift 2 ;;
        --manager)
            [[ $# -ge 2 ]] || { echo "error: --manager requires a value" >&2; exit 1; }
            MANAGER="$2"; shift 2 ;;
        -h|--help)
            usage; exit 0 ;;
        *)
            echo "error: unknown argument: $1" >&2; usage >&2; exit 1 ;;
    esac
done

if [[ -z "$SOURCE" ]]; then
    echo "error: --source is required (e.g. --source alice)" >&2
    usage >&2
    exit 1
fi

if [[ -z "$WASM" ]]; then
    echo "error: --wasm is required (path to the WASM to deploy)" >&2
    usage >&2
    exit 1
fi

if [[ ! "$WASM" = /* ]]; then
    WASM="$REPO_ROOT/$WASM"
fi

if [[ ! -f "$WASM" ]]; then
    echo "error: WASM file not found: $WASM" >&2
    echo "hint: build it first, e.g." >&2
    echo "  cargo build --target wasm32v1-none --release --manifest-path contracts/upgrade-manager/Cargo.toml" >&2
    exit 1
fi

if ! command -v stellar >/dev/null 2>&1; then
    echo "error: stellar CLI not found on PATH (v22+ required)" >&2
    exit 1
fi

log "Network:      $NETWORK"
log "Source key:   $SOURCE"
log "WASM:         $WASM"
if [[ -n "$MANAGER" ]]; then
    log "Manager (passed to constructor): $MANAGER"
fi

# Build the deploy command. A target contract whose constructor takes the
# manager's contract ID needs `-- --manager <id>` after the deploy options;
# the manager itself takes no constructor arguments.
ARGS=(--wasm "$WASM" --source "$SOURCE" --network "$NETWORK")
if [[ -n "$MANAGER" ]]; then
    ARGS+=(-- --manager "$MANAGER")
fi

CONTRACT_ID="$(stellar contract deploy "${ARGS[@]}")"

log "Deploy succeeded."
echo "$CONTRACT_ID"
