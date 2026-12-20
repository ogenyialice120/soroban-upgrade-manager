#!/usr/bin/env bash
# scripts/cleanup_testnet.sh
#
# Remove testnet keys created by docs/walkthrough.md.
#
# Usage:
#   bash scripts/cleanup_testnet.sh [--yes] [--help]
#
# Options:
#   --yes    Skip the confirmation prompt (for automated use).
#   --help   Print this help message and exit.

KEYS=("admin" "voter1" "voter2" "voter3")
SKIP_CONFIRM=0

usage() {
  cat <<EOF
Usage: $(basename "$0") [--yes] [--help]

Remove testnet keys created by docs/walkthrough.md:
  ${KEYS[*]}

Options:
  --yes    Skip the confirmation prompt.
  --help   Print this help and exit.

Each key is removed with: stellar keys remove <name>
If a key does not exist, the error is ignored.
EOF
}

# Parse arguments
for arg in "$@"; do
  case "$arg" in
    --help|-h)
      usage
      exit 0
      ;;
    --yes|-y)
      SKIP_CONFIRM=1
      ;;
    *)
      echo "Unknown option: $arg" >&2
      usage >&2
      exit 1
      ;;
  esac
done

# Confirmation prompt
if [ "$SKIP_CONFIRM" -eq 0 ]; then
  echo "This will remove testnet keys: ${KEYS[*]}"
  printf "Continue? [y/N] "
  read -r REPLY
  if [ "$REPLY" != "y" ] && [ "$REPLY" != "Y" ]; then
    echo "Aborted."
    exit 0
  fi
fi

echo "Removing testnet keys..."

for key in "${KEYS[@]}"; do
  echo -n "  Removing key '$key' ... "
  if stellar keys remove "$key" 2>/dev/null; then
    echo "done."
  else
    echo "not found or already removed."
  fi
done

echo "Cleanup complete."
