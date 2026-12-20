#!/usr/bin/env bash
# scripts/propose.sh
#
# Propose an upgrade on the upgrade-manager contract.
#
# Usage:
#   bash scripts/propose.sh --contract-id ID --wasm-hash HASH \
#       --description TEXT --source KEY --network NET [--dry-run]
#
# Options:
#   --contract-id   Upgrade-manager contract ID
#   --wasm-hash     SHA-256 hex hash of the new WASM (from upload_wasm.sh)
#   --description   Proposal description text
#   --source        Stellar key name or address
#   --network       Network to use (e.g. testnet, mainnet, futurenet)
#   --dry-run       Print the stellar command without executing it
#   --help          Show this help message and exit

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
CONTRACT_ID=""
WASM_HASH=""
DESCRIPTION=""
SOURCE=""
NETWORK=""
DRY_RUN=false

usage() {
    cat <<EOF
Usage: $SCRIPT_NAME --contract-id ID --wasm-hash HASH --description TEXT \\
    --source KEY --network NET [--dry-run]

Propose an upgrade on the upgrade-manager contract.

Options:
  --contract-id   Upgrade-manager contract ID
  --wasm-hash     SHA-256 hex hash of the new WASM (from upload_wasm.sh)
  --description   Proposal description text
  --source        Stellar key name or address
  --network       Network to use (e.g. testnet, mainnet, futurenet)
  --dry-run       Print the stellar command without executing it
  --help          Show this help message and exit

Example:
  bash scripts/propose.sh \\
      --contract-id CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4 \\
      --wasm-hash abc123def456 \\
      --description "Upgrade to v2: adds feature X" \\
      --source alice \\
      --network testnet
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --contract-id)  CONTRACT_ID="$2";  shift 2 ;;
        --wasm-hash)    WASM_HASH="$2";    shift 2 ;;
        --description)  DESCRIPTION="$2";  shift 2 ;;
        --source)       SOURCE="$2";       shift 2 ;;
        --network)      NETWORK="$2";      shift 2 ;;
        --dry-run)      DRY_RUN=true;      shift   ;;
        --help)         usage; exit 0               ;;
        *)
            echo "Unknown option: $1" >&2
            usage >&2
            exit 1
            ;;
    esac
done

if [[ -z "$CONTRACT_ID" || -z "$WASM_HASH" || -z "$DESCRIPTION" || -z "$SOURCE" || -z "$NETWORK" ]]; then
    echo "Error: --contract-id, --wasm-hash, --description, --source, and --network are all required." >&2
    usage >&2
    exit 1
fi

CMD=(stellar contract invoke
    --id "$CONTRACT_ID"
    --source "$SOURCE"
    --network "$NETWORK"
    --
    propose_upgrade
    --new_wasm_hash "$WASM_HASH"
    --description "$DESCRIPTION")

if $DRY_RUN; then
    echo "[DRY RUN] would execute: ${CMD[*]}"
else
    "${CMD[@]}"
fi
