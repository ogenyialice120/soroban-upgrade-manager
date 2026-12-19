// Check the timelock status of a proposal in the soroban-upgrade-manager
// contract and report when execution becomes permitted.
//
// Read-only: the call runs through server.simulateTransaction; no key is used
// and nothing is submitted to the network.
//
// Usage:
//   node check_timelock.js <CONTRACT_ID> <PROPOSAL_ID>
//   CONTRACT_ID=... PROPOSAL_ID=0 node check_timelock.js
//
// Environment variables:
//   CONTRACT_ID (or SOROBAN_CONTRACT_ID, or the first C... argument)
//   PROPOSAL_ID  (or the first numeric argument)
//   RPC_URL / SOROBAN_RPC_URL — Soroban RPC endpoint (defaults to testnet)
//   NETWORK_PASSPHRASE         — overrides the testnet passphrase

'use strict';

const {
  StellarSdk,
  readContractId,
  readProposalId,
  requireContractId,
  requireProposalId,
  rpcUrl,
  simulateRead,
  proposalIdScVal,
} = require('./common');
const { extractContractErrorCode, formatContractError } = require('./errors');

const LEDGER_SECONDS = 5;

function formatDuration(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.round((totalSeconds % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

async function main() {
  const positionals = process.argv.slice(2);
  const contractId = requireContractId(readContractId(positionals));
  const proposalId = requireProposalId(readProposalId(positionals));

  console.error(`Checking timelock for proposal ${proposalId} on contract ${contractId}`);
  console.error(`RPC: ${rpcUrl()} (simulation only — nothing is submitted)`);

  const scval = await simulateRead(contractId, 'time_until_executable', [
    proposalIdScVal(proposalId),
  ]);

  if (String(scval.switch().name) === 'scvError') {
    const code = extractContractErrorCode(scval);
    if (code != null) {
      throw Object.assign(new Error(formatContractError(code)), { contractErrorCode: code });
    }
    throw new Error(`Contract returned an error: ${scval.toXDR('base64')}`);
  }

  const remaining = Number(StellarSdk.scValToNative(scval));

  if (remaining === 0) {
    console.log(`Execution is permitted (0 ledgers remaining).`);
    console.log('You may call execute() on this proposal now.');
    return;
  }

  const approxSeconds = remaining * LEDGER_SECONDS;
  console.log(`${remaining} ledgers remaining (~${LEDGER_SECONDS}s per ledger).`);
  console.log(`Approximate wait: ${formatDuration(approxSeconds)} before execute() is allowed.`);
}

main().catch((err) => {
  if (err && err.contractErrorCode === 3) {
    console.error('ProposalNotFound: the contract has no proposal with that ID.');
  } else if (err && err.message && /ProposalNotFound/.test(err.message)) {
    console.error('ProposalNotFound: the contract has no proposal with that ID.');
  } else {
    console.error(err && err.message ? err.message : String(err));
  }
  process.exit(1);
});
