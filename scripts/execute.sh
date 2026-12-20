#!/usr/bin/env bash
# scripts/execute.sh
#
# Wrapper around `stellar contract invoke` for the upgrade-manager
# `execute()` entry point. Runs the cross-contract WASM upgrade for a queued
# proposal whose timelock has expired.
#
# Usage:
#   bash scripts/execute.sh \
#     --manager <MANAGER_CONTRACT_ID> \
#     --network <NETWORK> \
#     --proposal-id <ID>
#
# Notes:
# - No `--source` option is needed: execute() can be called by anyone, so no
#   address argument is authenticated. The Stellar CLI still needs an account
#   to pay fees; if your network config requires an explicit source, the CLI
#   picks it up from the network configuration.
# - execute() only succeeds while the proposal is Queued and
#   ledger.sequence() >= executable_at.

set -euo pipefail

PROGRAM_NAME="execute.sh"

usage() {
    cat <<'EOF'
Usage: execute.sh --manager <ID> --proposal-id <ID> [--network <NETWORK>]

Execute a queued upgrade-manager proposal via `stellar contract invoke`.
Anyone can call execute(); no signer/address argument is required.

Required options:
  --manager <ID>        Contract ID of the deployed upgrade manager.
  --proposal-id <ID>    Numeric ID of the proposal to execute.

Optional options:
  --network <NETWORK>   Network to use (default: testnet).
  -h, --help            Show this help and exit.

Examples:
  # Execute proposal 0 once its timelock has expired
  execute.sh --manager CABC... --network testnet --proposal-id 0

Exit status:
  0 on success; non-zero if the invoke fails (for example because the
  timelock has not expired yet, in which case a hint is printed).
EOF
}

die() {
    echo "ERROR [$PROGRAM_NAME]: $*" >&2
    exit 1
}

MANAGER=""
NETWORK="testnet"
PROPOSAL_ID=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --manager)
            [[ $# -ge 2 ]] || die "option --manager requires a value"
            MANAGER="$2"
            shift 2
            ;;
        --manager=*)
            MANAGER="${1#--manager=}"
            shift
            ;;
        --network)
            [[ $# -ge 2 ]] || die "option --network requires a value"
            NETWORK="$2"
            shift 2
            ;;
        --network=*)
            NETWORK="${1#--network=}"
            shift
            ;;
        --proposal-id)
            [[ $# -ge 2 ]] || die "option --proposal-id requires a value"
            PROPOSAL_ID="$2"
            shift 2
            ;;
        --proposal-id=*)
            PROPOSAL_ID="${1#--proposal-id=}"
            shift
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "ERROR [$PROGRAM_NAME]: unknown option: $1" >&2
            usage >&2
            exit 2
            ;;
    esac
done

[[ -n "$MANAGER" ]] || die "missing required option --manager <ID> (see --help)"
[[ -n "$PROPOSAL_ID" ]] || die "missing required option --proposal-id <ID> (see --help)"

[[ "$PROPOSAL_ID" =~ ^[0-9]+$ ]] ||
    die "--proposal-id must be a non-negative integer (got: '$PROPOSAL_ID')"

command -v stellar >/dev/null 2>&1 ||
    die "stellar CLI not found; install it from https://developers.stellar.org/docs/tools/developer-tools/stellar-cli"

echo "[$PROGRAM_NAME] Executing proposal $PROPOSAL_ID"
echo "[$PROGRAM_NAME]   manager: $MANAGER"
echo "[$PROGRAM_NAME]   network: $NETWORK"

INVOKE_OUTPUT=""
INVOKE_STATUS=0
INVOKE_OUTPUT="$(stellar contract invoke \
    --id "$MANAGER" \
    --network "$NETWORK" \
    -- execute \
    --proposal_id "$PROPOSAL_ID" 2>&1)" || INVOKE_STATUS=$?

if [[ "$INVOKE_STATUS" -eq 0 ]]; then
    echo "[$PROGRAM_NAME] Success: proposal $PROPOSAL_ID executed; the target contract WASM was replaced."
    [[ -n "$INVOKE_OUTPUT" ]] && printf '%s\n' "$INVOKE_OUTPUT"
    exit 0
fi

echo "ERROR [$PROGRAM_NAME]: execute failed (exit status $INVOKE_STATUS)." >&2
printf '%s\n' "$INVOKE_OUTPUT" >&2

# Map known contract errors to human-readable guidance.
case "$INVOKE_OUTPUT" in
    *TimelockNotExpired*)
        echo "  Hint: the timelock has not expired yet; wait until executable_at, then retry." >&2
        ;;
    *NotQueued*)
        echo "  Hint: the proposal is not Queued; finalize() it first (or it was already executed/cancelled/defeated)." >&2
        ;;
    *ProposalNotFound*)
        echo "  Hint: proposal $PROPOSAL_ID does not exist on this manager." >&2
        ;;
    *NotInitialized*)
        echo "  Hint: the manager contract has not been initialized yet." >&2
        ;;
    *)
        echo "  Hint: see the output above; docs/error-troubleshooting.md lists common errors." >&2
        ;;
esac

exit "$INVOKE_STATUS"
