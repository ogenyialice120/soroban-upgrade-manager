'use strict';

/**
 * Decode the numeric error codes returned by the Soroban Upgrade Manager
 * contract into a human-readable message.
 *
 * The contract returns failures as `Error(u32)` — see the `Error` enum in
 * `contracts/upgrade-manager/src/types.rs` and the "Error Codes" table in
 * `README.md`. Clients receive the failing code as a plain number, so this
 * module maps every code to its name, trigger and fix.
 *
 * Usage (CommonJS):
 *   const { decodeError } = require('../shared/error_decoder');
 *   decodeError(3); // "Error 3 (ProposalNotFound): ..."
 */

// Code -> { name, trigger, fix }
const ERRORS = {
  1: {
    name: 'AlreadyInitialized',
    trigger: 'initialize called when a Config entry already exists',
    fix: 'Do not call initialize more than once',
  },
  2: {
    name: 'Unauthorized',
    trigger: 'Admin-only function called by a non-admin address',
    fix: 'Use the admin address as caller',
  },
  3: {
    name: 'ProposalNotFound',
    trigger: 'get_proposal, vote, finalize, execute or cancel with an unknown proposal ID',
    fix: 'Use a valid proposal ID returned by propose_upgrade',
  },
  4: {
    name: 'VotingClosed',
    trigger: 'vote or finalize called on a proposal that is not Active',
    fix: 'Only vote on Active proposals; only finalize Active proposals',
  },
  5: {
    name: 'AlreadyVoted',
    trigger: 'vote called by an address that already voted on this proposal',
    fix: 'Each address may vote exactly once per proposal',
  },
  6: {
    name: 'NotQueued',
    trigger: 'execute or time_until_executable on a proposal that is not Queued',
    fix: 'Only execute Queued proposals',
  },
  7: {
    name: 'TimelockNotExpired',
    trigger: 'execute called before ledger.sequence() >= executable_at',
    fix: 'Wait until time_until_executable returns 0',
  },
  8: {
    name: 'ProposalDefeated',
    trigger:
      'never returned - finalize() returns ProposalStatus::Defeated as a success value, ' +
      'not this error',
    fix: 'N/A',
  },
  9: {
    name: 'DescriptionTooLong',
    trigger: 'propose_upgrade with a description longer than 256 bytes',
    fix: 'Shorten the description to <= 256 bytes',
  },
  10: {
    name: 'InvalidThreshold',
    trigger: 'initialize or update_config with approval_threshold_pct of 0 or > 100',
    fix: 'Use a value in the range 1-100',
  },
  11: {
    name: 'InvalidTimelockDelay',
    trigger: 'initialize or update_config with timelock_delay of 0',
    fix: 'Use a value >= 1',
  },
  12: {
    name: 'InvalidQuorum',
    trigger: 'initialize or update_config with quorum of 0',
    fix: 'Use a value >= 1',
  },
  13: {
    name: 'ProposalFinalized',
    trigger: 'cancel called on a proposal that is Executed, Cancelled or Defeated',
    fix: 'Only cancel Active or Queued proposals',
  },
  14: {
    name: 'NotInitialized',
    trigger: 'Any function called before initialize',
    fix: 'Call initialize first',
  },
  15: {
    name: 'Overflow',
    trigger: 'Arithmetic overflow in ledger sequence, vote count or proposal ID computation',
    fix: 'Should not occur in normal operation; indicates integer overflow',
  },
  16: {
    name: 'VotingPeriodEnded',
    trigger: 'vote called when ledger.sequence() > voting_ends_at',
    fix: 'Vote before the voting period ends',
  },
  17: {
    name: 'VotingStillActive',
    trigger: 'finalize called when ledger.sequence() <= voting_ends_at',
    fix: 'Wait until the voting period has ended',
  },
  18: {
    name: 'EmptyDescription',
    trigger: 'propose_upgrade with an empty description',
    fix: 'Provide a non-empty description (1-256 bytes)',
  },
  19: {
    name: 'InvalidVotingPeriod',
    trigger: 'initialize or update_config with voting_period of 0',
    fix: 'Use a value >= 1',
  },
};

/**
 * Format one error code.
 * @param {number|bigint|string} code - numeric error code (1-19).
 * @returns {string} "Error <code> (<Name>): <trigger>. Fix: <fix>" or an
 *   "unknown code" line for anything outside the known range.
 */
function decodeError(code) {
  const n = Number(code);
  if (!Number.isInteger(n)) {
    return `Unknown contract error (code ${code})`;
  }
  const info = ERRORS[n];
  if (!info) {
    return `Unknown contract error code ${n}`;
  }
  if (n === 8) {
    // ProposalDefeated exists in the Error enum but no function returns it.
    return (
      `Error 8 (ProposalDefeated): never returned - finalize() returns ` +
      `ProposalStatus::Defeated as a success value, not this error.`
    );
  }
  return `Error ${n} (${info.name}): ${info.trigger}. Fix: ${info.fix}`;
}

module.exports = { decodeError, ERRORS };
