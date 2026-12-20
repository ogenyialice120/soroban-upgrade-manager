#!/usr/bin/env bash
# scripts/propose.sh
#
# Propose an upgrade on the upgrade-manager contract.
#
# Idempotency: if PROPOSAL_ID is already set in .env, the proposal step is
# skipped. Re-running this script after a successful proposal is safe.
#
# Usage:
#   bash scripts/propose.sh --contract-id ID --wasm-hash HASH \
#       --description TEXT --source KEY --network NET [--dry-run]
#
# Options:
#   --contract-id   Upgrade-manager contract ID
#   --wasm-hash     SHA-256 hex hash of the new WASM
#   --description   Proposal description text
#   --source        Stellar key name or address
#   --network       Network (e.g. testnet, mainnet, futurenet)
#   --env-file      Path to .env file (default: .env)
#   --dry-run       Print the stellar command without executing it
#   --help          Show this help message and exit

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
CONTRACT_ID=""
WASM_HASH=""
DESCRIPTION=""
SOURCE=""
NETWORK=""
ENV_FILE=".env"
DRY_RUN=false

usage() {
    cat <<EOF
Usage: $SCRIPT_NAME --contract-id ID --wasm-hash HASH --description TEXT \
    --source KEY --network NET [--dry-run]

Propose an upgrade on the upgrade-manager contract.

Idempotency: if PROPOSAL_ID is already set in .env, the proposal step is
skipped. Re-running after a successful proposal is safe.

Options:
  --contract-id   Upgrade-manager contract ID
  --wasm-hash     SHA-256 hex hash of the new WASM
  --description   Proposal description text
  --source        Stellar key name or address
  --network       Network (e.g. testnet, mainnet, futurenet)
  --env-file      Path to .env file (default: .env)
  --dry-run       Print the stellar command without executing it
  --help          Show this help message and exit
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --contract-id)  CONTRACT_ID="$2";  shift 2 ;;
        --wasm-hash)    WASM_HASH="$2";    shift 2 ;;
        --description)  DESCRIPTION="$2";  shift 2 ;;
        --source)       SOURCE="$2";       shift 2 ;;
        --network)      NETWORK="$2";      shift 2 ;;
        --env-file)     ENV_FILE="$2";     shift 2 ;;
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

# Idempotency check: skip if PROPOSAL_ID already in .env
if [[ -f "$ENV_FILE" ]] && grep -q '^PROPOSAL_ID=' "$ENV_FILE"; then
    EXISTING_ID="$(grep '^PROPOSAL_ID=' "$ENV_FILE" | cut -d= -f2-)"
    echo "Skipping proposal: PROPOSAL_ID already set in $ENV_FILE: $EXISTING_ID"
    exit 0
fi

CMD=(stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" --network "$NETWORK"
    -- propose_upgrade --new_wasm_hash "$WASM_HASH" --description "$DESCRIPTION")

if $DRY_RUN; then
    echo "[DRY RUN] would execute: ${CMD[*]}"
else
    PROPOSAL_ID=$("${CMD[@]}")
    echo "Created proposal ID: $PROPOSAL_ID"
    echo "PROPOSAL_ID=$PROPOSAL_ID" >> "$ENV_FILE"
    echo "Written PROPOSAL_ID to $ENV_FILE"
fi
