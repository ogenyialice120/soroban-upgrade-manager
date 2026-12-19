"""Decode numeric error codes returned by the Soroban Upgrade Manager contract.

The contract returns failures as ``Error(u32)`` -- see the ``Error`` enum in
``contracts/upgrade-manager/src/types.rs`` and the "Error Codes" table in
``README.md``. Python clients receive the failing code as a plain integer, so
this module maps every code to its name, trigger and fix.

Usage::

    from error_decoder import decode_error
    print(decode_error(3))
"""

from __future__ import annotations

# code -> (name, trigger, fix)
ERRORS: dict[int, tuple[str, str, str]] = {
    1: ("AlreadyInitialized", "initialize called when a Config entry already exists",
        "Do not call initialize more than once"),
    2: ("Unauthorized", "Admin-only function called by a non-admin address",
        "Use the admin address as caller"),
    3: ("ProposalNotFound", "get_proposal, vote, finalize, execute or cancel with an unknown proposal ID",
        "Use a valid proposal ID returned by propose_upgrade"),
    4: ("VotingClosed", "vote or finalize called on a proposal that is not Active",
        "Only vote on Active proposals; only finalize Active proposals"),
    5: ("AlreadyVoted", "vote called by an address that already voted on this proposal",
        "Each address may vote exactly once per proposal"),
    6: ("NotQueued", "execute or time_until_executable on a proposal that is not Queued",
        "Only execute Queued proposals"),
    7: ("TimelockNotExpired", "execute called before ledger.sequence() >= executable_at",
        "Wait until time_until_executable returns 0"),
    8: ("ProposalDefeated", "never returned - finalize() returns ProposalStatus::Defeated as a success value, not this error",
        "N/A"),
    9: ("DescriptionTooLong", "propose_upgrade with a description longer than 256 bytes",
        "Shorten the description to <= 256 bytes"),
    10: ("InvalidThreshold", "initialize or update_config with approval_threshold_pct of 0 or > 100",
         "Use a value in the range 1-100"),
    11: ("InvalidTimelockDelay", "initialize or update_config with timelock_delay of 0",
         "Use a value >= 1"),
    12: ("InvalidQuorum", "initialize or update_config with quorum of 0",
         "Use a value >= 1"),
    13: ("ProposalFinalized", "cancel called on a proposal that is Executed, Cancelled or Defeated",
         "Only cancel Active or Queued proposals"),
    14: ("NotInitialized", "Any function called before initialize",
         "Call initialize first"),
    15: ("Overflow", "Arithmetic overflow in ledger sequence, vote count or proposal ID computation",
         "Should not occur in normal operation; indicates integer overflow"),
    16: ("VotingPeriodEnded", "vote called when ledger.sequence() > voting_ends_at",
         "Vote before the voting period ends"),
    17: ("VotingStillActive", "finalize called when ledger.sequence() <= voting_ends_at",
         "Wait until the voting period has ended"),
    18: ("EmptyDescription", "propose_upgrade with an empty description",
         "Provide a non-empty description (1-256 bytes)"),
    19: ("InvalidVotingPeriod", "initialize or update_config with voting_period of 0",
         "Use a value >= 1"),
}


def decode_error(code: object) -> str:
    """Return a human-readable description of a contract error code."""
    try:
        n = int(code)
    except (TypeError, ValueError):
        return f"Unknown contract error (code {code})"
    info = ERRORS.get(n)
    if info is None:
        return f"Unknown contract error code {n}"
    name, trigger, fix = info
    if n == 8:
        # ProposalDefeated exists in the Error enum but no function returns it.
        return ("Error 8 (ProposalDefeated): never returned - finalize() returns "
                "ProposalStatus::Defeated as a success value, not this error.")
    return f"Error {n} ({name}): {trigger}. Fix: {fix}"


if __name__ == "__main__":
    for code in sorted(ERRORS):
        print(decode_error(code))
