#!/usr/bin/env bash
# scripts/vote.sh
#
<<<<<<< HEAD
# Cast a vote on a proposal.
#
# Idempotency: if the voter has already voted (AlreadyVoted error), the script
# prints a notice and exits successfully. Re-running after a successful vote
# is safe.
#
# Usage:
#   bash scripts/vote.sh --contract-id ID --proposal-id NUM --approve BOOL \
#       --source KEY --network NET [--dry-run]
#
# Options:
#   --contract-id   Upgrade-manager contract ID
#   --proposal-id   Numeric proposal ID
#   --approve       true to vote YES, false to vote NO
#   --source        Stellar key name or address
#   --network       Network (e.g. testnet, mainnet, futurenet)
#   --dry-run       Print the stellar command without executing it
#   --help          Show this help message and exit

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
CONTRACT_ID=""
PROPOSAL_ID=""
APPROVE=""
SOURCE=""
NETWORK=""
DRY_RUN=false

usage() {
    cat <<EOF
Usage: $SCRIPT_NAME --contract-id ID --proposal-id NUM --approve BOOL \
    --source KEY --network NET [--dry-run]

Cast a vote on a proposal.

Idempotency: if the voter has already voted (AlreadyVoted error from the
contract), the script prints a notice and exits successfully. Re-running
after a successful vote is safe.

Options:
  --contract-id   Upgrade-manager contract ID
  --proposal-id   Numeric proposal ID
  --approve       true to vote YES, false to vote NO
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
        --approve)       APPROVE="$2";     shift 2 ;;
        --source)        SOURCE="$2";      shift 2 ;;
        --network)       NETWORK="$2";     shift 2 ;;
        --dry-run)       DRY_RUN=true;     shift   ;;
        --help)          usage; exit 0              ;;
        *)
            echo "Unknown option: $1" >&2
            usage >&2
            exit 1
=======
# Wrapper around `stellar contract invoke` for the upgrade-manager `vote()`
# entry point. Casts a YES/NO vote on a proposal from a given key.
#
# Usage:
#   bash scripts/vote.sh \
#     --manager <MANAGER_CONTRACT_ID> \
#     --source <KEY_NAME> \
#     --network <NETWORK> \
#     --voter <VOTER_ADDRESS> \
#     --proposal-id <ID> \
#     --approve <true|false>
#
# Notes:
# - `--source` is the Stellar CLI key name that signs (and pays for) the
#   transaction; `--voter` is the on-chain address whose vote is recorded.
#   They normally refer to the same identity (the contract calls
#   `voter.require_auth()`, so the signing key must be the voter's key).
# - `vote()` accepts one vote per address per proposal, only while the
#   proposal is Active and the voting period has not ended.

set -euo pipefail

PROGRAM_NAME="vote.sh"

usage() {
    cat <<'EOF'
Usage: vote.sh --manager <ID> --source <KEY> --voter <ADDR> --proposal-id <ID>
               --approve <true|false> [--network <NETWORK>]

Cast a YES/NO vote on an upgrade-manager proposal via `stellar contract invoke`.

Required options:
  --manager <ID>        Contract ID of the deployed upgrade manager.
  --source <KEY>        Stellar CLI key name that signs the transaction.
                        Must be the key that controls the voter address.
  --voter <ADDR>        On-chain address whose vote is recorded.
  --proposal-id <ID>    Numeric ID of the proposal to vote on.
  --approve <BOOL>      `true` for a YES vote, `false` for a NO vote.

Optional options:
  --network <NETWORK>   Network to use (default: testnet).
  -h, --help            Show this help and exit.

Examples:
  # Vote YES on proposal 0 as voter1 on testnet
  vote.sh --manager CABC... --source voter1 --network testnet \
          --voter GABC... --proposal-id 0 --approve true

  # Vote NO on proposal 0
  vote.sh --manager CABC... --source voter1 --network testnet \
          --voter GABC... --proposal-id 0 --approve false
EOF
}

die() {
    echo "ERROR [$PROGRAM_NAME]: $*" >&2
    exit 1
}

MANAGER=""
SOURCE=""
NETWORK="testnet"
VOTER=""
PROPOSAL_ID=""
APPROVE=""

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
        --source)
            [[ $# -ge 2 ]] || die "option --source requires a value"
            SOURCE="$2"
            shift 2
            ;;
        --source=*)
            SOURCE="${1#--source=}"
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
        --voter)
            [[ $# -ge 2 ]] || die "option --voter requires a value"
            VOTER="$2"
            shift 2
            ;;
        --voter=*)
            VOTER="${1#--voter=}"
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
        --approve)
            [[ $# -ge 2 ]] || die "option --approve requires a value"
            APPROVE="$2"
            shift 2
            ;;
        --approve=*)
            APPROVE="${1#--approve=}"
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
>>>>>>> b7d74962bd156beee85b702f2796e53b10664532
            ;;
    esac
done

<<<<<<< HEAD
if [[ -z "$CONTRACT_ID" || -z "$PROPOSAL_ID" || -z "$APPROVE" || -z "$SOURCE" || -z "$NETWORK" ]]; then
    echo "Error: --contract-id, --proposal-id, --approve, --source, and --network are all required." >&2
    usage >&2
    exit 1
fi

CMD=(stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" --network "$NETWORK"
    -- vote --proposal_id "$PROPOSAL_ID" --approve "$APPROVE")

if $DRY_RUN; then
    echo "[DRY RUN] would execute: ${CMD[*]}"
else
    # Idempotency: catch AlreadyVoted error and exit gracefully
    if OUTPUT=$("${CMD[@]}" 2>&1); then
        echo "Vote cast successfully."
        echo "$OUTPUT"
    elif grep -q "AlreadyVoted" <<< "$OUTPUT"; then
        echo "Notice: vote already cast by this address (AlreadyVoted). Skipping."
        exit 0
    else
        echo "$OUTPUT" >&2
        exit 1
    fi
fi
=======
[[ -n "$MANAGER" ]] || die "missing required option --manager <ID> (see --help)"
[[ -n "$SOURCE" ]] || die "missing required option --source <KEY> (see --help)"
[[ -n "$VOTER" ]] || die "missing required option --voter <ADDR> (see --help)"
[[ -n "$PROPOSAL_ID" ]] || die "missing required option --proposal-id <ID> (see --help)"
[[ -n "$APPROVE" ]] || die "missing required option --approve <true|false> (see --help)"

[[ "$APPROVE" == "true" || "$APPROVE" == "false" ]] ||
    die "--approve must be 'true' or 'false' (got: '$APPROVE')"

[[ "$PROPOSAL_ID" =~ ^[0-9]+$ ]] ||
    die "--proposal-id must be a non-negative integer (got: '$PROPOSAL_ID')"

command -v stellar >/dev/null 2>&1 ||
    die "stellar CLI not found; install it from https://developers.stellar.org/docs/tools/developer-tools/stellar-cli"

echo "[$PROGRAM_NAME] Voting $APPROVE on proposal $PROPOSAL_ID"
echo "[$PROGRAM_NAME]   manager: $MANAGER"
echo "[$PROGRAM_NAME]   voter:   $VOTER (signing key: $SOURCE)"
echo "[$PROGRAM_NAME]   network: $NETWORK"

INVOKE_OUTPUT=""
INVOKE_STATUS=0
INVOKE_OUTPUT="$(stellar contract invoke \
    --id "$MANAGER" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    -- vote \
    --voter "$VOTER" \
    --proposal_id "$PROPOSAL_ID" \
    --approve "$APPROVE" 2>&1)" || INVOKE_STATUS=$?

if [[ "$INVOKE_STATUS" -eq 0 ]]; then
    echo "[$PROGRAM_NAME] Success: vote recorded."
    [[ -n "$INVOKE_OUTPUT" ]] && printf '%s\n' "$INVOKE_OUTPUT"
    exit 0
fi

echo "ERROR [$PROGRAM_NAME]: vote failed (exit status $INVOKE_STATUS)." >&2
printf '%s\n' "$INVOKE_OUTPUT" >&2

# Map known contract errors to human-readable guidance.
case "$INVOKE_OUTPUT" in
    *ProposalNotFound*)
        echo "  Hint: proposal $PROPOSAL_ID does not exist on this manager." >&2
        ;;
    *VotingClosed*)
        echo "  Hint: the proposal is not Active; voting is closed." >&2
        ;;
    *VotingPeriodEnded*|*VotingStillActive*)
        echo "  Hint: the voting period has ended; wait for finalize()." >&2
        ;;
    *AlreadyVoted*)
        echo "  Hint: this address already voted on this proposal." >&2
        ;;
    *HasDelegated*)
        echo "  Hint: this voter delegated their vote; the delegate must vote instead." >&2
        ;;
    *NotInitialized*)
        echo "  Hint: the manager contract has not been initialized yet." >&2
        ;;
    *)
        echo "  Hint: see the output above; docs/error-troubleshooting.md lists common errors." >&2
        ;;
esac

exit "$INVOKE_STATUS"
>>>>>>> b7d74962bd156beee85b702f2796e53b10664532
