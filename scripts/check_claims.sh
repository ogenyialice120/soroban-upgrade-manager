#!/usr/bin/env bash
# scripts/check_claims.sh
#
# Validates docs/claims-audit.md against the test suite.
#
# Checks:
# 1. Every VERIFIED row has a test name in backticks.
# 2. Every named test exists as `fn <name>` in test.rs (whole-word match).
# 3. Every status is VERIFIED, REWORDED, or REMOVED.
#
# Usage:
#   bash scripts/check_claims.sh [--help]
#
# Arguments:
#   --help    Show this help message and exit
#
# Exit codes:
#   0 — all checks passed
#   1 — one or more checks failed
#
# Example:
#   bash scripts/check_claims.sh

set -euo pipefail

<<<<<<< HEAD
RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'
if [[ ! -t 1 ]]; then RED=''; GREEN=''; NC=''; fi

trap 'printf "%bError on line %s%b\n" "${RED}" "${LINENO}" "${NC}" >&2' ERR

# ---------------------------------------------------------------------------
# Prerequisite checks
# ---------------------------------------------------------------------------

if ! command -v grep &>/dev/null; then
    printf '%bError: grep not found. Please install grep.%b\n' "${RED}" "${NC}" >&2
    exit 1
fi
=======
# ---------------------------------------------------------------------------
# Help
# ---------------------------------------------------------------------------
show_help() {
    cat <<EOF
Usage: $(basename "$0") [--help]

Validate docs/claims-audit.md against the test suite.

Checks performed:
  1. Every VERIFIED row has a test function name in backticks.
  2. Every named test exists as "fn <name>" in test.rs (whole-word match).
  3. Every status value is VERIFIED, REWORDED, or REMOVED.

Arguments:
  --help    Show this help message and exit

Exit codes:
  0    All checks passed
  1    One or more checks failed

Example:
  bash scripts/check_claims.sh
EOF
}

# Parse --help before anything else
for arg in "$@"; do
    if [[ "$arg" == "--help" || "$arg" == "-h" ]]; then
        show_help
        exit 0
    fi
done
>>>>>>> f3f5e9cc0974b4866040ec928874d080c464659e

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CLAIMS_FILE="$REPO_ROOT/docs/claims-audit.md"
TEST_FILE="$REPO_ROOT/contracts/upgrade-manager/src/test.rs"

if [[ ! -f "$CLAIMS_FILE" ]]; then
    printf '%bERROR: claims audit file not found: %s%b\n' "${RED}" "$CLAIMS_FILE" "${NC}" >&2
    exit 1
fi

if [[ ! -f "$TEST_FILE" ]]; then
    printf '%bERROR: test file not found: %s%b\n' "${RED}" "$TEST_FILE" "${NC}" >&2
    exit 1
fi

ERRORS=0

# ---------------------------------------------------------------------------
# 1. Check that every VERIFIED row has a test name (non-empty backtick field)
# 2. Check that every status is valid
# 3. Check that every named test exists in test.rs
# ---------------------------------------------------------------------------

# Extract table rows (lines starting with |). Skip header and separator rows.
# Columns: | # | claim | source | function | test_name | status |
# We expect at least 6 pipe-separated fields per data row.

while IFS= read -r line; do
    # Skip header separator rows (contain only dashes and pipes)
    if [[ "$line" =~ ^\|[[:space:]]*--- ]] || [[ "$line" =~ ^\|[[:space:]]*#[[:space:]]+\| ]]; then
        continue
    fi

    # Skip section headers, empty lines, and non-table lines
    if [[ -z "$line" ]] || [[ "$line" != "|"* ]]; then
        continue
    fi

    # Remove leading and trailing | then split by |
    trimmed="${line#"|"}"
    trimmed="${trimmed%"|"}"

    IFS='|' read -ra FIELDS <<< "$trimmed"
    # Clean up whitespace from each field
    for i in "${!FIELDS[@]}"; do
<<<<<<< HEAD
        # shellcheck disable=SC2004
        FIELDS[$i]="$(echo "${FIELDS[$i]}" | tr -s '[:space:]' ' ' | sed 's/^ //;s/ $//')"
=======
        FIELDS[i]="$(echo "${FIELDS[$i]}" | tr -s '[:space:]' ' ' | sed 's/^ //;s/ $//')"
>>>>>>> f3f5e9cc0974b4866040ec928874d080c464659e
    done

    num_fields=${#FIELDS[@]}

    # For the main claims tables, we expect columns:
    # # | claim | source | function | test_name | status = 6 fields
    # For the REWORDED/REMOVED table:
    # # | original_claim | source | what_wrong | action = 5 fields
    # We only validate status and test_name for the 6-field tables.

    if [[ "$num_fields" -ge 6 ]]; then
        # 6-field table: status is last field, test_name is second-to-last
        status="${FIELDS[$((num_fields - 1))]}"
        test_name_raw="${FIELDS[$((num_fields - 2))]}"

        # Validate status
        if [[ "$status" != "VERIFIED" && "$status" != "REWORDED" && "$status" != "REMOVED" ]]; then
            # Skip if it looks like a separator (all dashes)
            if [[ "$status" == *---* ]]; then
                continue
            fi
            printf '%bERROR: Invalid status '"'"'%s'"'"' in row: %s%b\n' "${RED}" "$status" "$line" "${NC}" >&2
            ERRORS=$((ERRORS + 1))
            continue
        fi

        # For VERIFIED rows, test_name must be non-empty and exist in test.rs.
        # A VERIFIED row whose test column is N/A is not verifiable and must fail.
        if [[ "$status" == "VERIFIED" ]]; then
            if [[ "$test_name_raw" == "N/A"* ]]; then
                printf '%bERROR: VERIFIED row has N/A test column (not verifiable): %s%b\n' "${RED}" "$line" "${NC}" >&2
                ERRORS=$((ERRORS + 1))
                continue
            fi
<<<<<<< HEAD
            # Extract test names from backtick-quoted strings
=======
            # Extract test names from backtick-quoted strings.
            # SC2016: single quotes are intentional — the pattern contains PCRE
            # metacharacters (\K, \w) that must not be interpreted by the shell.
>>>>>>> f3f5e9cc0974b4866040ec928874d080c464659e
            # shellcheck disable=SC2016
            test_names=$(echo "$test_name_raw" | grep -oP '`\Ktest_\w+(?=`)' || true)

            if [[ -z "$test_names" ]]; then
                printf '%bERROR: VERIFIED row has no test function name in backticks: %s%b\n' "${RED}" "$line" "${NC}" >&2
                ERRORS=$((ERRORS + 1))
                continue
            fi

            # Check each test name exists in test.rs
            while IFS= read -r tname; do
                if [[ -z "$tname" ]]; then
                    continue
                fi
                # Whole-word match: fn <name> in test.rs
                if ! grep -qE "fn ${tname}\b" "$TEST_FILE"; then
                    printf '%bERROR: Test function '"'"'%s'"'"' not found in test.rs%b\n' "${RED}" "${tname}" "${NC}" >&2
                    ERRORS=$((ERRORS + 1))
                fi
            done <<< "$test_names"
        fi
    fi

done < "$CLAIMS_FILE"

# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------

if [[ "$ERRORS" -gt 0 ]]; then
<<<<<<< HEAD
    printf '\n'
=======
    echo ""
>>>>>>> f3f5e9cc0974b4866040ec928874d080c464659e
    printf '%bFAILED: %s error(s) found in claims audit.%b\n' "${RED}" "$ERRORS" "${NC}" >&2
    exit 1
fi

printf '%bOK: All claims audit checks passed.%b\n' "${GREEN}" "${NC}"
exit 0
