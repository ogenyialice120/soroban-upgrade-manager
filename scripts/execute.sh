#!/usr/bin/env bash
# scripts/execute.sh
#
# Execute a queued upgrade proposal.
#
# Idempotency: re-running after a successful execute is safe; the contract
# will return ProposalFinalized if already executed, and the script exits
# successfully in that case.
#
# Usage:
#   bash scripts/execute.sh --contract-id ID --proposal-id NUM \
#       --source KEY --network NET [--dry-run]
#
# Options:
#   --contract-id   Upgrade-manager contract ID
#   --proposal-id   Numeric proposal ID
#   --source        Stellar key name or address
#   --network       Network (e.g. testnet, mainnet, futurenet)
#   --dry-run       Print the stellar command without executing it
#   --help          Show this help message and exit

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
CONTRACT_ID=""
PROPOSAL_ID=""
SOURCE=""
NETWORK=""
DRY_RUN=false

usage() {
    cat <<EOF
Usage: $SCRIPT_NAME --contract-id ID --proposal-id NUM \
    --source KEY --network NET [--dry-run]

Execute a queued upgrade proposal.

Idempotency: if the proposal is already executed (ProposalFinalized error
from the contract), the script prints a notice and exits successfully.
Re-running after a successful execute is safe.

Options:
  --contract-id   Upgrade-manager contract ID
  --proposal-id   Numeric proposal ID
  --source        Stellar key name or address
  --network       Network (e.g. testnet, mainnet, futurenet)
  --dry-run       Print the stellar command without executing it
  --help          Show this help message and exit
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --contract-id)   CONTRACT_ID="$2"; shift 2 ;;
        --proposal-id)   PROPOSAL_ID="$2"; shift 2 ;;
        --source)        SOURCE="$2";      shift 2 ;;
        --network)       NETWORK="$2";     shift 2 ;;
        --dry-run)       DRY_RUN=true;     shift   ;;
        --help)          usage; exit 0              ;;
        *)
            echo "Unknown option: $1" >&2
            usage >&2
            exit 1
            ;;
    esac
done

if [[ -z "$CONTRACT_ID" || -z "$PROPOSAL_ID" || -z "$SOURCE" || -z "$NETWORK" ]]; then
    echo "Error: --contract-id, --proposal-id, --source, and --network are all required." >&2
    usage >&2
    exit 1
fi

CMD=(stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" --network "$NETWORK"
    -- execute --proposal_id "$PROPOSAL_ID")

if $DRY_RUN; then
    echo "[DRY RUN] would execute: ${CMD[*]}"
else
    # Idempotency: catch ProposalFinalized (already executed) error and exit gracefully
    if OUTPUT=$("${CMD[@]}" 2>&1); then
        echo "Proposal executed successfully."
        echo "$OUTPUT"
    elif grep -q "ProposalFinalized" <<< "$OUTPUT"; then
        echo "Notice: proposal already executed. Skipping."
        exit 0
    else
        echo "$OUTPUT" >&2
        exit 1
    fi
fi
