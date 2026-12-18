#!/usr/bin/env bash
# scripts/finalize.sh
#
# Wrapper around `stellar contract invoke … -- finalize` for the
# Soroban Upgrade Manager contract.
#
# Usage:
#   bash scripts/finalize.sh --manager <CONTRACT_ID> \
#                             --network  <NETWORK>     \
#                             --proposal-id <ID>
#
# The result printed by the Stellar CLI is the new ProposalStatus value,
# either "Queued" (the proposal passed and is waiting for the timelock) or
# "Defeated" (the proposal failed to meet quorum or the approval threshold).
#
# finalize does not require --source because anyone can call it.
#
# Example:
#   bash scripts/finalize.sh \
#     --manager CCSOYARHTTTE6I5WT27EHGQEHZZMNI6KNT6SCTWDYIK6TDJ3HA3RLYDW \
#     --network testnet \
#     --proposal-id 0

set -euo pipefail

# ---------------------------------------------------------------------------
# Defaults
# ---------------------------------------------------------------------------
MANAGER=""
NETWORK=""
PROPOSAL_ID=""

# ---------------------------------------------------------------------------
# Help
# ---------------------------------------------------------------------------
usage() {
  cat <<EOF
Usage: $(basename "$0") --manager <CONTRACT_ID> --network <NETWORK> --proposal-id <ID>

Finalize a proposal on the Soroban Upgrade Manager contract and print the
resulting ProposalStatus: Queued (passed) or Defeated (failed).

Required arguments:
  --manager      <CONTRACT_ID>   Stellar contract ID of the upgrade-manager.
  --network      <NETWORK>       Stellar network name (e.g. testnet, mainnet).
  --proposal-id  <ID>            Numeric ID of the proposal to finalize.

Options:
  --help         Show this help message and exit.

Notes:
  - finalize can be called by anyone; no --source key is needed.
  - The voting period must have ended before finalize succeeds.
  - The result is printed verbatim from the Stellar CLI output.

Example:
  bash scripts/finalize.sh \\
    --manager CCSOYARHTTTE6I5WT27EHGQEHZZMNI6KNT6SCTWDYIK6TDJ3HA3RLYDW \\
    --network testnet \\
    --proposal-id 0
EOF
}

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
while [[ $# -gt 0 ]]; do
  case "$1" in
    --manager)
      MANAGER="$2"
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
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: Unknown argument: $1" >&2
      echo "Run '$(basename "$0") --help' for usage." >&2
      exit 1
      ;;
  esac
done

# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------
MISSING=()
[[ -z "$MANAGER"     ]] && MISSING+=("--manager")
[[ -z "$NETWORK"     ]] && MISSING+=("--network")
[[ -z "$PROPOSAL_ID" ]] && MISSING+=("--proposal-id")

if [[ ${#MISSING[@]} -gt 0 ]]; then
  echo "ERROR: Missing required argument(s): ${MISSING[*]}" >&2
  echo "Run '$(basename "$0") --help' for usage." >&2
  exit 1
fi

# Proposal ID must be a non-negative integer.
if ! [[ "$PROPOSAL_ID" =~ ^[0-9]+$ ]]; then
  echo "ERROR: --proposal-id must be a non-negative integer, got: $PROPOSAL_ID" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# Invoke
# ---------------------------------------------------------------------------
echo "[finalize] Manager:     $MANAGER"
echo "[finalize] Network:     $NETWORK"
echo "[finalize] Proposal ID: $PROPOSAL_ID"
echo "[finalize] Calling finalize …"

RESULT=$(stellar contract invoke \
  --id "$MANAGER" \
  --network "$NETWORK" \
  -- finalize \
  --proposal_id "$PROPOSAL_ID")

echo "[finalize] Result: $RESULT"
