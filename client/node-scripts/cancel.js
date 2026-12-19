// Cancel an Active or Queued proposal in the soroban-upgrade-manager contract.
//
// This is a write: the stored admin must sign the transaction. The admin
// secret key is read from ADMIN_SECRET_KEY (or STELLAR_SECRET_KEY), and the
// admin address is passed as the `caller` argument so the contract's
// require_admin check passes.
//
// Usage:
//   node cancel.js <PROPOSAL_ID> [CONTRACT_ID]
//   CONTRACT_ID=... ADMIN_SECRET_KEY=... PROPOSAL_ID=0 node cancel.js
//
// Environment variables:
//   CONTRACT_ID (or SOROBAN_CONTRACT_ID, or a trailing C... argument)
//   PROPOSAL_ID  (or the first numeric argument)
//   ADMIN_SECRET_KEY / STELLAR_SECRET_KEY — the admin's secret key (required)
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
  networkPassphrase,
  server,
} = require('./common');
const { extractContractErrorCode, formatContractError } = require('./errors');

const POLL_INTERVAL_MS = 2000;
const MAX_POLLS = 30;

function adminKeypair() {
  const secret =
    process.env.ADMIN_SECRET_KEY || process.env.STELLAR_SECRET_KEY || process.argv[2];
  if (!secret) {
    console.error('Error: missing admin secret key.');
    console.error('Set ADMIN_SECRET_KEY (or STELLAR_SECRET_KEY) to the admin account secret key.');
    process.exit(1);
  }
  try {
    return StellarSdk.Keypair.fromSecret(secret);
  } catch (_) {
    console.error('Error: the provided admin secret key is not a valid Stellar secret key.');
    process.exit(1);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function submitAndWait(rpcServer, transaction, keypair) {
  transaction.sign(keypair);
  const sendResponse = await rpcServer.sendTransaction(transaction);
  const status = sendResponse && sendResponse.status;
  if (status === 'ERROR' || sendResponse.error) {
    const code = extractContractErrorCode(
      (sendResponse.error && sendResponse.error.resultXdr) ||
        (sendResponse.error && sendResponse.error.message)
    );
    if (code != null) {
      throw Object.assign(new Error(formatContractError(code)), { contractErrorCode: code });
    }
    throw new Error(`Submission failed: ${JSON.stringify(sendResponse.error || sendResponse)}`);
  }
  const hash = sendResponse.hash || sendResponse.id || transaction.hash().toString('hex');

  let polls = 0;
  let response = sendResponse;
  while (polls < MAX_POLLS) {
    if (response && (response.status === 'SUCCESSFUL' || response.status === 'COMPLETED')) {
      return { hash, response };
    }
    if (response && response.status === 'FAILED') {
      const code = extractContractErrorCode(response.resultXdr);
      if (code != null) {
        throw Object.assign(new Error(formatContractError(code)), {
          contractErrorCode: code,
        });
      }
      throw new Error(`Transaction ${hash} failed on network.`);
    }
    await sleep(POLL_INTERVAL_MS);
    polls += 1;
    response = await rpcServer.getTransaction(hash);
  }
  throw new Error(`Timed out waiting for transaction ${hash} to settle.`);
}

async function main() {
  const positionals = process.argv.slice(2).filter((value) => !value.startsWith('S'));
  const contractId = requireContractId(readContractId(positionals));
  const proposalId = requireProposalId(readProposalId(positionals));
  const keypair = adminKeypair();
  const adminAddress = keypair.publicKey();

  console.error(`Cancelling proposal ${proposalId} on contract ${contractId}`);
  console.error(`Admin (signer): ${adminAddress}`);
  console.error(`RPC: ${rpcUrl()}`);

  const rpcServer = server();
  const accountResponse = await rpcServer.getAccount(adminAddress);
  const account = new StellarSdk.Account(adminAddress, accountResponse.sequence);

  const contract = new StellarSdk.Contract(contractId);
  const callerScVal = new StellarSdk.Address(adminAddress).toScVal();
  const proposalIdScVal = StellarSdk.nativeToScVal(BigInt(proposalId), { type: 'u64' });

  const transaction = new StellarSdk.TransactionBuilder(account, {
    fee: '100',
    networkPassphrase: networkPassphrase(),
  })
    .addOperation(contract.call('cancel', callerScVal, proposalIdScVal))
    .setTimeout(30)
    .build();

  const { hash } = await submitAndWait(rpcServer, transaction, keypair);
  console.log(`Success: proposal ${proposalId} cancelled.`);
  console.log(`Transaction hash: ${hash}`);
}

main().catch((err) => {
  const code = err && err.contractErrorCode;
  if (code === 2) {
    console.error(
      'Unauthorized: the signer is not the stored admin. Confirm the admin secret key.'
    );
  } else if (code === 13) {
    console.error(
      'ProposalFinalized: the proposal is already Executed, Cancelled, or Defeated and cannot be cancelled.'
    );
  } else if (code === 3) {
    console.error('ProposalNotFound: the contract has no proposal with that ID.');
  } else if (code != null) {
    console.error(formatContractError(code));
  } else {
    console.error(err && err.message ? err.message : String(err));
  }
  process.exit(1);
});
