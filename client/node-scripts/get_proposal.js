// Read and pretty-print a proposal from the soroban-upgrade-manager contract.
//
// Read-only: the call is executed via server.simulateTransaction, so no key is
// needed and nothing is submitted to the network.
//
// Usage:
//   node get_proposal.js <CONTRACT_ID> <PROPOSAL_ID>
//   CONTRACT_ID=... PROPOSAL_ID=0 node get_proposal.js
//
// Environment variables:
//   CONTRACT_ID (or SOROBAN_CONTRACT_ID, or the first C... argument)
//   PROPOSAL_ID  (or the first numeric argument)
//   RPC_URL / SOROBAN_RPC_URL — Soroban RPC endpoint (defaults to testnet)
//   NETWORK_PASSPHRASE         — overrides the testnet passphrase

'use strict';

const { StellarSdk, readContractId, readProposalId, requireContractId, requireProposalId, rpcUrl, simulateRead, proposalIdScVal } =
  require('./common');
const { extractContractErrorCode, formatContractError } = require('./errors');

const LEDGER_SECONDS = 5;

function describeStatus(status) {
  const names = {
    active: 'Active — voting is open',
    queued: 'Queued — vote passed, waiting for the timelock',
    executed: 'Executed — upgrade already performed',
    cancelled: 'Cancelled — removed by the admin',
    defeated: 'Defeated — quorum or threshold not met',
  };
  if (typeof status !== 'string') {
    return JSON.stringify(status);
  }
  const key = status.replace(/^scv/, '').toLowerCase();
  return names[key] !== undefined ? `${status} — ${names[key]}` : status;
}

function hexOf(value) {
  if (Buffer.isBuffer(value)) {
    return `0x${value.toString('hex')}`;
  }
  if (value && typeof value.toString === 'function' && value.type === 'Buffer') {
    return `0x${Buffer.from(value.data).toString('hex')}`;
  }
  return String(value);
}

function formatValue(value) {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Buffer.isBuffer(value)) {
    return `0x${value.toString('hex')}`;
  }
  if (value && typeof value === 'object' && !(value instanceof StellarSdk.Address)) {
    try {
      return JSON.stringify(value, (_key, inner) =>
        typeof inner === 'bigint' ? inner.toString() : Buffer.isBuffer(inner) ? hexOf(inner) : inner
      );
    } catch (_) {
      return String(value);
    }
  }
  if (value && typeof value.toString === 'function' && value.constructor.name === 'Address') {
    return value.toString();
  }
  return String(value);
}

function ledgersToApprox(ledgers) {
  const totalSeconds = ledgers * LEDGER_SECONDS;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.round((totalSeconds % 3600) / 60);
  return hours > 0 ? `~${hours}h ${minutes}m` : `~${minutes}m`;
}

function printProposal(proposal) {
  const rows = [
    ['id', formatValue(proposal.id)],
    ['status', describeStatus(formatValue(proposal.status))],
    ['title', formatValue(proposal.title)],
    ['description', formatValue(proposal.description)],
    ['target', formatValue(proposal.target)],
    ['new_wasm_hash', hexOf(proposal.new_wasm_hash)],
    ['metadata_hash', hexOf(proposal.metadata_hash)],
    ['proposer', formatValue(proposal.proposer)],
    ['created_at', `${formatValue(proposal.created_at)} (ledger)`],
    [
      'voting_ends_at',
      `${formatValue(proposal.voting_ends_at)} (ledger, ~${ledgersToApprox(
        Number(formatValue(proposal.voting_ends_at)) - Number(formatValue(proposal.created_at))
      )} of voting)`,
    ],
    [
      'executable_at',
      proposal.executable_at === 0 || BigInt(formatValue(proposal.executable_at)) === 0n
        ? '0 (not finalized)'
        : `${formatValue(proposal.executable_at)} (ledger)`,
    ],
    ['yes_votes', formatValue(proposal.yes_votes)],
    ['no_votes', formatValue(proposal.no_votes)],
    ['snap_voting_period', formatValue(proposal.snap_voting_period)],
    ['snap_timelock_delay', formatValue(proposal.snap_timelock_delay)],
    ['snap_quorum', formatValue(proposal.snap_quorum)],
    ['snap_threshold_pct', formatValue(proposal.snap_threshold_pct)],
  ];

  const width = Math.max(...rows.map(([name]) => name.length));
  console.log('Proposal');
  console.log('='.repeat(80));
  for (const [name, value] of rows) {
    console.log(`${name.padEnd(width)}  ${value}`);
  }
  console.log('='.repeat(80));
}

async function main() {
  const positionals = process.argv.slice(2);
  const contractId = requireContractId(readContractId(positionals));
  const proposalId = requireProposalId(readProposalId(positionals));

  console.error(`Reading proposal ${proposalId} from contract ${contractId}`);
  console.error(`RPC: ${rpcUrl()} (simulation only — nothing is submitted)`);

  const scval = await simulateRead(contractId, 'get_proposal', [proposalIdScVal(proposalId)]);

  if (String(scval.switch().name) === 'scvError') {
    const code = extractContractErrorCode(scval);
    if (code != null) {
      throw Object.assign(new Error(formatContractError(code)), { contractErrorCode: code });
    }
    throw new Error(`Contract returned an error: ${scval.toXDR('base64')}`);
  }

  const proposal = StellarSdk.scValToNative(scval);
  printProposal(proposal);
}

main().catch((err) => {
  if (err && err.contractErrorCode === 3) {
    console.error(
      `ProposalNotFound: no proposal with ID matches this contract. Check the proposal ID and the contract ID.`
    );
  } else if (err && err.message && /ProposalNotFound/.test(err.message)) {
    console.error('ProposalNotFound: the contract has no proposal with that ID.');
  } else {
    console.error(err && err.message ? err.message : String(err));
  }
  process.exit(1);
});
