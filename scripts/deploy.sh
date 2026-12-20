#!/usr/bin/env bash
# scripts/deploy.sh
#
# Deploy the upgrade-manager contract.
#
# Idempotency: if CONTRACT_ID is already set in .env, deployment is skipped.
# Re-running this script after a successful deployment is safe.
#
# Usage:
#   bash scripts/deploy.sh --wasm PATH --source KEY --network NET [--dry-run]
#
# Options:
#   --wasm      Path to the upgrade-manager .wasm file
#   --source    Stellar key name or address
#   --network   Network (e.g. testnet, mainnet, futurenet)
#   --env-file  Path to .env file (default: .env)
#   --dry-run   Print the stellar command without executing it
#   --help      Show this help message and exit

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
WASM=""
SOURCE=""
NETWORK=""
ENV_FILE=".env"
DRY_RUN=false

usage() {
    cat <<EOF
Usage: $SCRIPT_NAME --wasm PATH --source KEY --network NET [--dry-run]

Deploy the upgrade-manager contract.

Idempotency: if CONTRACT_ID is already set in .env, deployment is skipped.
Re-running after a successful deployment is safe.

Options:
  --wasm      Path to the upgrade-manager .wasm file
  --source    Stellar key name or address
  --network   Network (e.g. testnet, mainnet, futurenet)
  --env-file  Path to .env file (default: .env)
  --dry-run   Print the stellar command without executing it
  --help      Show this help message and exit
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --wasm)      WASM="$2";     shift 2 ;;
        --source)    SOURCE="$2";   shift 2 ;;
        --network)   NETWORK="$2";  shift 2 ;;
        --env-file)  ENV_FILE="$2"; shift 2 ;;
        --dry-run)   DRY_RUN=true;  shift   ;;
        --help)      usage; exit 0           ;;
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

# Idempotency check: skip if CONTRACT_ID already in .env
if [[ -f "$ENV_FILE" ]] && grep -q '^CONTRACT_ID=' "$ENV_FILE"; then
    EXISTING_ID="$(grep '^CONTRACT_ID=' "$ENV_FILE" | cut -d= -f2-)"
    echo "Skipping deployment: CONTRACT_ID already set in $ENV_FILE: $EXISTING_ID"
    exit 0
fi

CMD=(stellar contract deploy --wasm "$WASM" --source "$SOURCE" --network "$NETWORK")

if $DRY_RUN; then
    echo "[DRY RUN] would execute: ${CMD[*]}"
else
    CONTRACT_ID=$("${CMD[@]}")
    echo "Deployed contract ID: $CONTRACT_ID"
    echo "CONTRACT_ID=$CONTRACT_ID" >> "$ENV_FILE"
    echo "Written CONTRACT_ID to $ENV_FILE"
fi
