#!/usr/bin/env bash
# scripts/common.sh
#
# Shared configuration loader for all wrapper scripts.
#
# Usage: source "$(dirname "$0")/common.sh" at the top of each script.
#
# Behaviour:
#   1. Locates the repository root (the directory that contains this script's
#      parent directory).
#   2. If a .env file exists at the repo root, sources it so that environment
#      variables are available to the calling script.
#   3. Exports the five standard variables so sub-processes inherit them.
#      Variables already set in the environment are not overwritten.
#
# Variables exported (all optional — scripts must handle empty values):
#   MANAGER_ID   — upgrade-manager contract ID
#   TARGET_ID    — target contract ID
#   NETWORK      — Stellar network name (default: testnet)
#   SOURCE_KEY   — key alias or secret for the admin / proposer / source
#   VOTER_KEY    — key alias or secret for a voter

# Resolve the repo root as the parent of the scripts/ directory.
_COMMON_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$_COMMON_SCRIPT_DIR/.." && pwd)"

# Source .env if it exists.
_ENV_FILE="$REPO_ROOT/.env"
if [[ -f "$_ENV_FILE" ]]; then
    # shellcheck source=/dev/null
    source "$_ENV_FILE"
fi

# Apply defaults for variables not set by .env or the caller's environment.
: "${MANAGER_ID:=}"
: "${TARGET_ID:=}"
: "${NETWORK:=testnet}"
: "${SOURCE_KEY:=}"
: "${VOTER_KEY:=}"

# Export so child processes inherit the values.
export MANAGER_ID TARGET_ID NETWORK SOURCE_KEY VOTER_KEY
