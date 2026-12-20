"""
propose_and_vote.py — Minimal Python example for the Soroban Upgrade Manager.

Submits a `propose_upgrade` transaction followed by a `vote` transaction
(approve=True) against the upgrade manager contract on the Stellar testnet.

All secrets and configuration are read from environment variables.
No private keys are ever hardcoded.

Usage:
    See README.md for environment variable documentation and a full example.
"""

import os
import sys

# ---------------------------------------------------------------------------
# Environment variable loading
# ---------------------------------------------------------------------------

def require_env(name: str) -> str:
    """Return the value of an environment variable, or exit with an error."""
    value = os.environ.get(name)
    if not value:
        print(f"ERROR: required environment variable '{name}' is not set.", file=sys.stderr)
        sys.exit(1)
    return value


def optional_env(name: str, default: str) -> str:
    return os.environ.get(name, default)


def load_config() -> dict:
    return {
        "rpc_url": optional_env("RPC_URL", "https://soroban-testnet.stellar.org"),
        "network_passphrase": optional_env(
            "NETWORK_PASSPHRASE", "Test SDF Network ; September 2015"
        ),
        "contract_id": require_env("CONTRACT_ID"),
        "proposer_secret": require_env("PROPOSER_SECRET"),
        "voter_secret": require_env("VOTER_SECRET"),
        "target_contract_id": require_env("TARGET_CONTRACT_ID"),
        "new_wasm_hash": require_env("NEW_WASM_HASH"),
        "description": optional_env("DESCRIPTION", "Upgrade via Python client"),
        "proposal_id": int(optional_env("PROPOSAL_ID", "0")),
    }


# ---------------------------------------------------------------------------
# Main logic
# ---------------------------------------------------------------------------

def main() -> None:
    # Import here so a missing dependency produces a clear error message.
    try:
        from stellar_sdk import Keypair, Network, SorobanServer, TransactionBuilder
        from stellar_sdk import scval
        from stellar_sdk.exceptions import SdkError
    except ImportError as exc:
        print(
            f"ERROR: stellar-sdk is not installed. "
            f"Run: pip install -r requirements.txt\nDetails: {exc}",
            file=sys.stderr,
        )
        sys.exit(1)

    cfg = load_config()

    # --- Keypairs -----------------------------------------------------------
    try:
        proposer_kp = Keypair.from_secret(cfg["proposer_secret"])
        voter_kp = Keypair.from_secret(cfg["voter_secret"])
    except Exception as exc:
        print(f"ERROR: invalid secret key — {exc}", file=sys.stderr)
        sys.exit(1)

    print("Proposer address :", proposer_kp.public_key)
    print("Voter address    :", voter_kp.public_key)
    print()

    server = SorobanServer(cfg["rpc_url"])

    # -----------------------------------------------------------------------
    # Step 1 — propose_upgrade
    # -----------------------------------------------------------------------
    print("--- Step 1: propose_upgrade ---")

    proposer_account = server.load_account(proposer_kp.public_key)

    # Build the argument list expected by propose_upgrade:
    #   propose_upgrade(proposer: Address, target: Address, new_wasm_hash: Bytes, description: String)
    new_wasm_bytes = bytes.fromhex(cfg["new_wasm_hash"])

    propose_args = [
        scval.to_address(proposer_kp.public_key),
        scval.to_address(cfg["target_contract_id"]),
        scval.to_bytes(new_wasm_bytes),
        scval.to_string(cfg["description"]),
    ]

    propose_tx = (
        TransactionBuilder(
            source_account=proposer_account,
            network_passphrase=cfg["network_passphrase"],
            base_fee=100,
        )
        .append_invoke_contract_function_op(
            contract_id=cfg["contract_id"],
            function_name="propose_upgrade",
            parameters=propose_args,
        )
        .set_timeout(30)
        .build()
    )

    # Simulate to obtain footprint and resource fee, then sign and send.
    try:
        propose_tx = server.prepare_transaction(propose_tx)
    except SdkError as exc:
        print(f"ERROR: simulation of propose_upgrade failed — {exc}", file=sys.stderr)
        sys.exit(1)

    propose_tx.sign(proposer_kp)

    try:
        propose_response = server.send_transaction(propose_tx)
        print("propose_upgrade tx hash :", propose_response.hash)
    except SdkError as exc:
        print(f"ERROR: propose_upgrade submission failed — {exc}", file=sys.stderr)
        sys.exit(1)

    # Wait for the transaction to be confirmed.
    propose_result = _wait_for_transaction(server, propose_response.hash)
    if propose_result is None:
        print("ERROR: propose_upgrade transaction did not complete in time.", file=sys.stderr)
        sys.exit(1)

    print("propose_upgrade status :", propose_result.status)
    print("propose_upgrade result :", propose_result.result_xdr)
    print()

    # -----------------------------------------------------------------------
    # Step 2 — vote (approve=True)
    # -----------------------------------------------------------------------
    print("--- Step 2: vote ---")

    voter_account = server.load_account(voter_kp.public_key)

    # vote(voter: Address, proposal_id: u32, approve: bool)
    vote_args = [
        scval.to_address(voter_kp.public_key),
        scval.to_uint32(cfg["proposal_id"]),
        scval.to_bool(True),
    ]

    vote_tx = (
        TransactionBuilder(
            source_account=voter_account,
            network_passphrase=cfg["network_passphrase"],
            base_fee=100,
        )
        .append_invoke_contract_function_op(
            contract_id=cfg["contract_id"],
            function_name="vote",
            parameters=vote_args,
        )
        .set_timeout(30)
        .build()
    )

    try:
        vote_tx = server.prepare_transaction(vote_tx)
    except SdkError as exc:
        print(f"ERROR: simulation of vote failed — {exc}", file=sys.stderr)
        sys.exit(1)

    vote_tx.sign(voter_kp)

    try:
        vote_response = server.send_transaction(vote_tx)
        print("vote tx hash :", vote_response.hash)
    except SdkError as exc:
        print(f"ERROR: vote submission failed — {exc}", file=sys.stderr)
        sys.exit(1)

    vote_result = _wait_for_transaction(server, vote_response.hash)
    if vote_result is None:
        print("ERROR: vote transaction did not complete in time.", file=sys.stderr)
        sys.exit(1)

    print("vote status :", vote_result.status)
    print("vote result :", vote_result.result_xdr)
    print()
    print("Done.")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _wait_for_transaction(server, tx_hash: str, retries: int = 10):
    """Poll for a submitted transaction until it is confirmed or retries run out."""
    import time

    try:
        from stellar_sdk import SorobanServer  # noqa: F401 — only for type context
        from stellar_sdk.soroban_rpc import GetTransactionStatus
    except ImportError:
        return None

    for attempt in range(retries):
        response = server.get_transaction(tx_hash)
        if response.status != GetTransactionStatus.NOT_FOUND:
            return response
        time.sleep(2)
        print(f"  waiting for confirmation… (attempt {attempt + 1}/{retries})")

    return None


if __name__ == "__main__":
    main()
