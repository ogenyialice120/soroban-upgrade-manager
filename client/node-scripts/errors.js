// Shared error decoder helper for the soroban-upgrade-manager client scripts.
//
// The contract declares its errors with #[contracterror] in
// contracts/upgrade-manager/src/types.rs. When a call fails, Soroban surfaces
// the numeric contract error code (either in the simulated return value or in
// the failed-transaction result codes). This module maps those codes back to
// human-readable names so scripts can print actionable messages.

'use strict';

const ERROR_NAMES = {
  1: 'AlreadyInitialized',
  2: 'Unauthorized',
  3: 'ProposalNotFound',
  4: 'VotingClosed',
  5: 'AlreadyVoted',
  6: 'NotQueued',
  7: 'TimelockNotExpired',
  8: 'ProposalDefeated',
  9: 'DescriptionTooLong',
  10: 'InvalidThreshold',
  11: 'InvalidTimelockDelay',
  12: 'InvalidQuorum',
  13: 'ProposalFinalized',
  14: 'NotInitialized',
  15: 'Overflow',
  16: 'VotingPeriodEnded',
  17: 'VotingStillActive',
  18: 'EmptyDescription',
  19: 'InvalidVotingPeriod',
  20: 'EmptyTitle',
  21: 'TitleTooLong',
  22: 'HasDelegated',
  23: 'CannotDelegateToSelf',
  24: 'NotDelegating',
  25: 'ProposalRateLimitExceeded',
};

const ERROR_HINTS = {
  ProposalNotFound:
    'No proposal exists with that ID. Create one with propose_upgrade first, or check the ID argument.',
  Unauthorized: 'The caller is not the stored admin. Only the admin may perform this action.',
  ProposalFinalized:
    'The proposal is already Executed, Cancelled, or Defeated and cannot change state.',
  NotQueued: 'The proposal is not Queued. Execute requires a proposal that passed its vote and left the timelock.',
  TimelockNotExpired: 'The timelock has not elapsed yet. Wait until executable_at and retry.',
  VotingClosed: 'The proposal is not Active; voting (or finalize) is closed for it.',
  AlreadyVoted: 'This address already voted on the proposal; each address may vote once.',
  VotingPeriodEnded: 'The voting window has closed; no more votes are accepted.',
  VotingStillActive: 'The voting period has not ended yet; finalize is not allowed.',
  NotInitialized: 'The contract has not been initialized; call initialize first.',
};

/** Map a numeric contract error code to its declared name. */
function errorName(code) {
  return ERROR_NAMES[code] || `UnknownContractError(${code})`;
}

/** Human-readable hint for an error name, when one exists. */
function errorHint(name) {
  return ERROR_HINTS[name] || 'See docs/error-troubleshooting.md for the full error catalogue.';
}

/** Format an error name plus hint as one printable line. */
function formatContractError(code) {
  const name = errorName(code);
  return `Contract error: ${name} (code ${code}) — ${errorHint(name)}`;
}

/**
 * Extract the numeric contract error code from a simulated or failed result.
 *
 * Handles the shapes returned by @stellar/stellar-sdk's rpc layer:
 *  - an XDR ScVal that is an scvError carrying a contract error code
 *  - a string such as "Error(Contract, #3, Error(Invalid, ActionNotAuthorized))"
 *  - a raw numeric code
 */
function extractContractErrorCode(input) {
  if (input == null) {
    return null;
  }
  if (typeof input === 'number' && Number.isInteger(input)) {
    return input;
  }
  if (typeof input === 'string') {
    const match = /Contract,\s*#(\d+)/.exec(input);
    if (match) {
      return Number(match[1]);
    }
    const numeric = Number(input);
    if (Number.isInteger(numeric) && ERROR_NAMES[numeric]) {
      return numeric;
    }
    return null;
  }
  // XDR ScVal path.
  try {
    if (typeof input.switch === 'function' && String(input.switch().name) === 'scvError') {
      const err = input.error();
      const code = err && typeof err.code === 'function' ? err.code() : undefined;
      const value = code && typeof code.value === 'number' ? code.value : Number(code);
      if (Number.isInteger(value)) {
        return value;
      }
    }
  } catch (_) {
    // Fall through: unknown shape.
  }
  return null;
}

/** Decode any failure thrown or returned by the SDK into a printable message. */
function describeFailure(err) {
  const code = extractContractErrorCode(err);
  if (code != null) {
    return formatContractError(code);
  }
  if (typeof err === 'string') {
    const parsed = extractContractErrorCode(err);
    if (parsed != null) {
      return formatContractError(parsed);
    }
    return err;
  }
  const resultCodes =
    err && err.response && err.response.data && err.response.data.extras
      ? err.response.data.extras.result_codes
      : undefined;
  if (resultCodes) {
    const parsed = extractContractErrorCode(String(resultCodes));
    if (parsed != null) {
      return formatContractError(parsed);
    }
    return `Transaction failed: ${JSON.stringify(resultCodes)}`;
  }
  return `Request failed: ${(err && err.message) || String(err)}`;
}

module.exports = {
  errorName,
  errorHint,
  formatContractError,
  extractContractErrorCode,
  describeFailure,
};
