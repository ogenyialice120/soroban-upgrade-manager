#!/usr/bin/env bash
# scripts/deploy.sh
#
# Deploy the upgrade-manager contract to the Stellar network.
#
# Usage:
#   bash scripts/deploy.sh --wasm PATH --source KEY --network NET [--dry-run]
#
# Options:
#   --wasm      Path to the upgrade-manager .wasm file
#   --source    Stellar key name or address
#   --network   Network to use (e.g. testnet, mainnet, futurenet)
#   --dry-run   Print the stellar command without executing it
#   --help      Show this help message and exit

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
WASM=""
SOURCE=""
NETWORK=""
DRY_RUN=false

usage() {
    cat <<EOF
Usage: $SCRIPT_NAME --wasm PATH --source KEY --network NET [--dry-run]

Deploy the upgrade-manager contract to the Stellar network.

Options:
  --wasm      Path to the upgrade-manager .wasm file
  --source    Stellar key name or address
  --network   Network to use (e.g. testnet, mainnet, futurenet)
  --dry-run   Print the stellar command without executing it
  --help      Show this help message and exit

Example:
  bash scripts/deploy.sh \\
      --wasm target/wasm32v1-none/release/soroban_upgrade_manager.wasm \\
      --source alice \\
      --network testnet
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --wasm)    WASM="$2";    shift 2 ;;
        --source)  SOURCE="$2";  shift 2 ;;
        --network) NETWORK="$2"; shift 2 ;;
        --dry-run) DRY_RUN=true; shift   ;;
        --help)    usage; exit 0          ;;
        *)
            echo "Unknown option: $1" >&2
            usage >&2
            exit 1
            ;;
    esac
done

if [[ -z "$WASM" || -z "$SOURCE" || -z "$NETWORK" ]]; then
    echo "Error: --wasm, --source, and --network are all required." >&2
    usage >&2
    exit 1
fi

CMD=(stellar contract deploy --wasm "$WASM" --source "$SOURCE" --network "$NETWORK")

if $DRY_RUN; then
    echo "[DRY RUN] would execute: ${CMD[*]}"
else
    "${CMD[@]}"
fi
