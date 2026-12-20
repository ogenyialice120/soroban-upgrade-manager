#!/usr/bin/env bash
# scripts/upload_wasm.sh
#
# Upload a WASM file to the Stellar network and print the returned hash.
#
# Usage:
#   bash scripts/upload_wasm.sh --wasm PATH --source KEY --network NET
#
# Options:
#   --wasm      Path to the .wasm file to upload
#   --source    Stellar key name or address to sign the upload transaction
#   --network   Network to use (e.g. testnet, mainnet, futurenet)
#   --help      Show this help message and exit
#
# Output:
#   Prints the 32-byte hex WASM hash returned by stellar contract upload.
#
# Example:
#   V2_HASH=$(bash scripts/upload_wasm.sh \
#       --wasm contracts/upgrade-manager/tests/fixtures/target_v2.wasm \
#       --source alice \
#       --network testnet)
#   echo "WASM hash: $V2_HASH"

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
WASM=""
SOURCE=""
NETWORK=""

usage() {
    cat <<EOF
Usage: $SCRIPT_NAME --wasm PATH --source KEY --network NET

Upload a WASM file to the Stellar network and print the returned hash.

Options:
  --wasm      Path to the .wasm file to upload
  --source    Stellar key name or address to sign the upload transaction
  --network   Network to use (e.g. testnet, mainnet, futurenet)
  --help      Show this help message and exit

Example:
  V2_HASH=\$(bash scripts/upload_wasm.sh \\
      --wasm path/to/contract.wasm \\
      --source alice \\
      --network testnet)
  echo "WASM hash: \$V2_HASH"
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --wasm)     WASM="$2";    shift 2 ;;
        --source)   SOURCE="$2";  shift 2 ;;
        --network)  NETWORK="$2"; shift 2 ;;
        --help)     usage; exit 0 ;;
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

if [[ ! -f "$WASM" ]]; then
    echo "Error: WASM file not found at: $WASM" >&2
    exit 1
fi

HASH=$(stellar contract upload --wasm "$WASM" --source "$SOURCE" --network "$NETWORK")
echo "$HASH"
