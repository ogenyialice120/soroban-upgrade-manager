#!/usr/bin/env bash
# scripts/proposal_status.sh
#
# Fetches a proposal from the upgrade-manager contract and prints a
# human-readable summary: status, vote counts, voting deadline, and
# timelock expiry.
#
# Usage:
#   bash scripts/proposal_status.sh [--manager ID] [--network NET] --proposal-id N
#
# Arguments:
#   --manager      MANAGER_ID    Upgrade-manager contract ID
#                                (falls back to $MANAGER_ID from .env)
#   --network      NETWORK       Stellar network name (default: testnet)
#                                (falls back to $NETWORK from .env)
#   --proposal-id  ID            Numeric proposal ID (required)
#   --help                       Show this help message and exit
#
# Example:
#   bash scripts/proposal_status.sh --manager CXXX... --network testnet --proposal-id 0
#
# Dependencies:
#   stellar CLI (v22+)
#   jq (optional — used for JSON formatting when available)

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

Fetch a proposal from the upgrade-manager contract and print a human-readable
summary including status, vote counts, voting deadline, and timelock expiry.

Options:
  --manager      ID    Upgrade-manager contract ID
                       (falls back to \$MANAGER_ID from .env)
  --network      NET   Stellar network name (default: testnet)
                       (falls back to \$NETWORK from .env)
  --proposal-id  N     Numeric proposal ID to look up (required)
  --help               Show this help message and exit

Examples:
  # Using CLI flags
  bash scripts/proposal_status.sh \\
    --manager CCSOYARHTTTE6I5WT27EHGQEHZZMNI6KNT6SCTWDYIK6TDJ3HA3RLYDW \\
    --network testnet \\
    --proposal-id 0

  # Using .env
  echo 'MANAGER_ID=CCSOYARH...' > .env
  bash scripts/proposal_status.sh --proposal-id 0
EOF
}

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
PROPOSAL_ID=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --help|-h)
            show_help
            exit 0
            ;;
        --manager)
            MANAGER_ID="$2"
            shift 2
            ;;
        --network)
            NETWORK="$2"
            shift 2
            ;;
        --proposal-id)
            PROPOSAL_ID="$2"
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
# Validate required values
# ---------------------------------------------------------------------------
if [[ -z "${MANAGER_ID:-}" ]]; then
    echo "ERROR: --manager is required (or set MANAGER_ID in .env)" >&2
    exit 1
fi

if [[ -z "${PROPOSAL_ID:-}" ]]; then
    echo "ERROR: --proposal-id is required" >&2
    exit 1
fi

if [[ -z "${NETWORK:-}" ]]; then
    NETWORK=testnet
fi

# ---------------------------------------------------------------------------
# Fetch the raw proposal JSON
# ---------------------------------------------------------------------------
echo "Fetching proposal $PROPOSAL_ID from $MANAGER_ID on $NETWORK ..."
echo ""

RAW_JSON=$(stellar contract invoke \
    --id "$MANAGER_ID" \
    --network "$NETWORK" \
    -- get_proposal \
    --proposal_id "$PROPOSAL_ID" 2>&1) || {
    echo "ERROR: stellar contract invoke failed:" >&2
    echo "$RAW_JSON" >&2
    exit 1
}

# ---------------------------------------------------------------------------
# Format output
# ---------------------------------------------------------------------------
# If jq is available, use it for field extraction; otherwise use grep/sed.
if command -v jq &>/dev/null; then
    # jq path: clean, reliable field extraction
    PROPOSAL_ID_VAL=$(echo "$RAW_JSON" | jq -r '.id // "N/A"')
    TARGET=$(echo "$RAW_JSON"         | jq -r '.target // "N/A"')
    WASM_HASH=$(echo "$RAW_JSON"      | jq -r '.new_wasm_hash // "N/A"')
    STATUS=$(echo "$RAW_JSON"         | jq -r '.status // "N/A"')
    PROPOSER=$(echo "$RAW_JSON"       | jq -r '.proposer // "N/A"')
    DESCRIPTION=$(echo "$RAW_JSON"    | jq -r '.description // "N/A"')
    CREATED_AT=$(echo "$RAW_JSON"     | jq -r '.created_at // "N/A"')
    VOTING_ENDS_AT=$(echo "$RAW_JSON" | jq -r '.voting_ends_at // "N/A"')
    EXECUTABLE_AT=$(echo "$RAW_JSON"  | jq -r '.executable_at // "N/A"')
    YES_VOTES=$(echo "$RAW_JSON"      | jq -r '.yes_votes // "N/A"')
    NO_VOTES=$(echo "$RAW_JSON"       | jq -r '.no_votes // "N/A"')
else
    # Fallback: basic field extraction without jq
    extract_field() {
        echo "$RAW_JSON" | grep -oP "\"$1\":\s*\K[^,}\]]*" | tr -d '"' | head -1 || echo "N/A"
    }
    PROPOSAL_ID_VAL=$(extract_field "id")
    TARGET=$(extract_field "target")
    WASM_HASH=$(extract_field "new_wasm_hash")
    STATUS=$(extract_field "status")
    PROPOSER=$(extract_field "proposer")
    DESCRIPTION=$(extract_field "description")
    CREATED_AT=$(extract_field "created_at")
    VOTING_ENDS_AT=$(extract_field "voting_ends_at")
    EXECUTABLE_AT=$(extract_field "executable_at")
    YES_VOTES=$(extract_field "yes_votes")
    NO_VOTES=$(extract_field "no_votes")
fi

# Compute total votes and YES percentage when both counts are numbers
TOTAL_VOTES="N/A"
YES_PCT="N/A"
if [[ "$YES_VOTES" =~ ^[0-9]+$ ]] && [[ "$NO_VOTES" =~ ^[0-9]+$ ]]; then
    TOTAL_VOTES=$(( YES_VOTES + NO_VOTES ))
    if [[ "$TOTAL_VOTES" -gt 0 ]]; then
        YES_PCT=$(( YES_VOTES * 100 / TOTAL_VOTES ))
    else
        YES_PCT=0
    fi
fi

# Indicate whether the timelock has expired (executable_at = 0 means not yet finalized)
TIMELOCK_STATUS="not finalized yet"
if [[ "$EXECUTABLE_AT" =~ ^[0-9]+$ ]] && [[ "$EXECUTABLE_AT" -gt 0 ]]; then
    TIMELOCK_STATUS="execute after ledger $EXECUTABLE_AT"
fi

# ---------------------------------------------------------------------------
# Print summary
# ---------------------------------------------------------------------------
cat <<EOF
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Proposal Summary
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  ID            : $PROPOSAL_ID_VAL
  Status        : $STATUS
  Proposer      : $PROPOSER
  Description   : $DESCRIPTION

  Target        : $TARGET
  New WASM hash : $WASM_HASH

  Created at    : ledger $CREATED_AT
  Voting ends   : ledger $VOTING_ENDS_AT
  Timelock      : $TIMELOCK_STATUS

  YES votes     : $YES_VOTES
  NO  votes     : $NO_VOTES
  Total votes   : $TOTAL_VOTES
  YES %         : ${YES_PCT}%
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
EOF
