#!/usr/bin/env bash
# scripts/propose.sh
#
# Wrapper around `stellar contract invoke … -- propose_upgrade` for the
# Soroban Upgrade Manager contract.
#
# Usage:
#   bash scripts/propose.sh --manager     <CONTRACT_ID>  \
#                            --source      <KEY_NAME>     \
#                            --network     <NETWORK>      \
#                            --proposer    <ADDRESS>      \
#                            --target      <CONTRACT_ID>  \
#                            --wasm-hash   <HASH_HEX>     \
#                            --description "<TEXT>"
#
# On success the Stellar CLI prints the new proposal ID (a u32), which this
# script echoes with a label so it is easy to capture in a variable:
#
#   PROPOSAL_ID=$(bash scripts/propose.sh … | grep "^Proposal ID:" | awk '{print $3}')
#
# Example:
#   bash scripts/propose.sh \
#     --manager   CCSOYARHTTTE6I5WT27EHGQEHZZMNI6KNT6SCTWDYIK6TDJ3HA3RLYDW \
#     --source    alice \
#     --network   testnet \
#     --proposer  GBTKMKD6D3SB7LB5B4F2SO64B5GF2SROGK4LYGTNDARFB2WEJDMETWXI \
#     --target    CBIV5DVEAKHGS3KQMBJB6J4KPQIVOHKNFE2IDS7UADHWNBST466MKBWQ \
#     --wasm-hash 847f384de0399e007643b51c7b4b421e29a9e5f28f8b53f320593fbbee2d1f3c \
#     --description "Upgrade target to v2: add rate limiting"

set -euo pipefail

# ---------------------------------------------------------------------------
# Defaults
# ---------------------------------------------------------------------------
MANAGER=""
SOURCE=""
NETWORK=""
PROPOSER=""
TARGET=""
WASM_HASH=""
DESCRIPTION=""

# ---------------------------------------------------------------------------
# Help
# ---------------------------------------------------------------------------
usage() {
  cat <<EOF
Usage: $(basename "$0") --manager <CONTRACT_ID> --source <KEY_NAME> --network <NETWORK> \\
                        --proposer <ADDRESS> --target <CONTRACT_ID> \\
                        --wasm-hash <HASH_HEX> --description "<TEXT>"

Create an upgrade proposal on the Soroban Upgrade Manager contract and print
the returned proposal ID.

Required arguments:
  --manager      <CONTRACT_ID>   Stellar contract ID of the upgrade-manager.
  --source       <KEY_NAME>      Stellar key name used to sign the transaction
                                 (must match --proposer).
  --network      <NETWORK>       Stellar network name (e.g. testnet, mainnet).
  --proposer     <ADDRESS>       Stellar address of the proposer (must sign).
  --target       <CONTRACT_ID>   Contract ID of the contract to be upgraded.
  --wasm-hash    <HASH_HEX>      SHA-256 hex hash of the new WASM already
                                 uploaded to the network.
  --description  <TEXT>          Human-readable description of the upgrade
                                 (1–256 bytes, non-empty).

Options:
  --help         Show this help message and exit.

Output:
  Prints the proposal ID returned by the contract on success.
  Format: "Proposal ID: <N>"

Example:
  bash scripts/propose.sh \\
    --manager   CCSOYARHTTTE6I5WT27EHGQEHZZMNI6KNT6SCTWDYIK6TDJ3HA3RLYDW \\
    --source    alice \\
    --network   testnet \\
    --proposer  GBTKMKD6D3SB7LB5B4F2SO64B5GF2SROGK4LYGTNDARFB2WEJDMETWXI \\
    --target    CBIV5DVEAKHGS3KQMBJB6J4KPQIVOHKNFE2IDS7UADHWNBST466MKBWQ \\
    --wasm-hash 847f384de0399e007643b51c7b4b421e29a9e5f28f8b53f320593fbbee2d1f3c \\
    --description "Upgrade target to v2: add rate limiting"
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
    --source)
      SOURCE="$2"
      shift 2
      ;;
    --network)
      NETWORK="$2"
      shift 2
      ;;
    --proposer)
      PROPOSER="$2"
      shift 2
      ;;
    --target)
      TARGET="$2"
      shift 2
      ;;
    --wasm-hash)
      WASM_HASH="$2"
      shift 2
      ;;
    --description)
      DESCRIPTION="$2"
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
[[ -z "$SOURCE"      ]] && MISSING+=("--source")
[[ -z "$NETWORK"     ]] && MISSING+=("--network")
[[ -z "$PROPOSER"    ]] && MISSING+=("--proposer")
[[ -z "$TARGET"      ]] && MISSING+=("--target")
[[ -z "$WASM_HASH"   ]] && MISSING+=("--wasm-hash")
[[ -z "$DESCRIPTION" ]] && MISSING+=("--description")

if [[ ${#MISSING[@]} -gt 0 ]]; then
  echo "ERROR: Missing required argument(s): ${MISSING[*]}" >&2
  echo "Run '$(basename "$0") --help' for usage." >&2
  exit 1
fi

# Description must be non-empty (already guaranteed by the check above) and
# at most 256 bytes.
DESC_BYTES=${#DESCRIPTION}
if [[ "$DESC_BYTES" -gt 256 ]]; then
  echo "ERROR: --description is $DESC_BYTES bytes; maximum is 256 bytes." >&2
  exit 1
fi

# WASM hash should be a 64-character hex string (SHA-256).
if ! [[ "$WASM_HASH" =~ ^[0-9a-fA-F]{64}$ ]]; then
  echo "ERROR: --wasm-hash must be a 64-character hex string (SHA-256), got: $WASM_HASH" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# Invoke
# ---------------------------------------------------------------------------
echo "[propose] Manager:     $MANAGER"
echo "[propose] Source:      $SOURCE"
echo "[propose] Network:     $NETWORK"
echo "[propose] Proposer:    $PROPOSER"
echo "[propose] Target:      $TARGET"
echo "[propose] WASM hash:   $WASM_HASH"
echo "[propose] Description: $DESCRIPTION"
echo "[propose] Calling propose_upgrade …"

RESULT=$(stellar contract invoke \
  --id      "$MANAGER" \
  --source  "$SOURCE"  \
  --network "$NETWORK" \
  -- propose_upgrade \
  --proposer      "$PROPOSER"    \
  --target        "$TARGET"      \
  --new_wasm_hash "$WASM_HASH"   \
  --description   "$DESCRIPTION")

echo "Proposal ID: $RESULT"
