# Common commands for soroban-upgrade-manager.
#
# Every target runs the exact command used in .github/workflows/ci.yml so that
# `make ci` reproduces the CI checks locally. The exceptions are `fmt` and
# `build-fixtures`, which CI never runs (CI only checks formatting and verifies
# committed fixtures against SHA256SUMS).

.PHONY: help build test lint fmt fmt-check build-wasm verify-fixtures build-fixtures check-claims ci

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

build: ## Build the workspace natively (cargo build --workspace)
	cargo build --workspace

test: ## Run the test suite (cargo test --workspace)
	cargo test --workspace

lint: ## Run clippy with warnings denied (as in CI)
	cargo clippy --workspace --all-targets -- -D warnings

fmt: ## Apply rustfmt to the workspace
	cargo fmt --all

fmt-check: ## Check formatting without modifying files (as in CI)
	cargo fmt --all -- --check

build-wasm: ## Build the upgrade-manager WASM for wasm32v1-none
	cargo build --target wasm32v1-none --release --manifest-path contracts/upgrade-manager/Cargo.toml

verify-fixtures: ## Verify committed fixture WASMs match SHA256SUMS (as in CI)
	cd contracts/upgrade-manager/tests/fixtures && sha256sum -c SHA256SUMS

build-fixtures: ## Rebuild the example-target fixture WASMs and SHA256SUMS
	bash scripts/build_fixtures.sh

check-claims: ## Validate docs/claims-audit.md against the test suite
	bash scripts/check_claims.sh

ci: fmt-check lint build test build-wasm check-claims verify-fixtures ## Run all CI checks locally
