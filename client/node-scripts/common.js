// Shared helpers for the soroban-upgrade-manager client scripts.
//
// Centralises argument/env parsing, RPC server construction, and read-only
// contract calls via simulation. Read-only queries never sign or submit a
// transaction: they build the transaction around a throwaway source account
// and ask the RPC node to simulate it.

'use strict';

const StellarSdk = require('@stellar/stellar-sdk');

const TESTNET_RPC_URL = 'https://soroban-testnet.stellar.org:443';
const TESTNET_PASSPHRASE = StellarSdk.Networks.TESTNET;

function usageExit(message) {
  console.error(`Error: ${message}`);
  console.error('Set CONTRACT_ID (or pass it as an argument), RPC_URL / SOROBAN_RPC_URL,');
  console.error('and PROPOSAL_ID (or pass the proposal ID as an argument).');
  process.exit(1);
}

function readContractId(positionals) {
  const fromArg = positionals.find((value) => value.startsWith('C') && value.length >= 50);
  return process.env.CONTRACT_ID || process.env.SOROBAN_CONTRACT_ID || fromArg || null;
}

function readProposalId(positionals) {
  const fromEnv = process.env.PROPOSAL_ID;
  if (fromEnv !== undefined) {
    const parsed = Number(fromEnv);
    if (!Number.isInteger(parsed) || parsed < 0) {
      usageExit(`PROPOSAL_ID must be a non-negative integer, got "${fromEnv}".`);
    }
    return parsed;
  }
  const numeric = positionals.map(Number).find((value) => Number.isInteger(value) && value >= 0);
  if (numeric === undefined) {
    return null;
  }
  return numeric;
}

function requireContractId(contractId) {
  if (!contractId) {
    usageExit('missing contract ID');
  }
  return contractId;
}

function requireProposalId(proposalId) {
  if (proposalId === null || proposalId === undefined) {
    usageExit('missing proposal ID');
  }
  return proposalId;
}

function rpcUrl() {
  return process.env.RPC_URL || process.env.SOROBAN_RPC_URL || TESTNET_RPC_URL;
}

function networkPassphrase() {
  return process.env.NETWORK_PASSPHRASE || TESTNET_PASSPHRASE;
}

function server() {
  const url = rpcUrl();
  const server = new StellarSdk.rpc.Server(url, { allowHttp: url.startsWith('http://') });
  return server;
}

/** Throwaway account used as the source of read-only (simulated) transactions. */
function readOnlySourceAccount() {
  const keypair = StellarSdk.Keypair.randomPublicKey();
  return new StellarSdk.Account(keypair.publicKey(), '0');
}

/**
 * Run a read-only contract method and return the raw simulated ScVal.
 *
 * `args` must already be ScVal values built with the SDK conversion helpers.
 */
async function simulateRead(contractId, methodName, args) {
  const rpcServer = server();
  const contract = new StellarSdk.Contract(contractId);
  const transaction = new StellarSdk.TransactionBuilder(readOnlySourceAccount(), {
    fee: '100',
    networkPassphrase: networkPassphrase(),
  })
    .addOperation(contract.call(methodName, ...args))
    .setTimeout(30)
    .build();

  const simulation = await rpcServer.simulateTransaction(transaction);
  if (simulation && simulation.error) {
    const { extractContractErrorCode, formatContractError } = require('./errors');
    const code = extractContractErrorCode(simulation.error);
    if (code != null) {
      const err = new Error(formatContractError(code));
      err.contractErrorCode = code;
      throw err;
    }
    throw new Error(`Simulation failed: ${simulation.error}`);
  }
  const result = simulation && simulation.result;
  if (!result || !result.retval) {
    throw new Error('Simulation returned no result value.');
  }
  return StellarSdk.xdr.ScVal.fromXDR(result.retval, 'base64');
}

/** u64 ScVal for proposal IDs. */
function proposalIdScVal(proposalId) {
  return StellarSdk.nativeToScVal(BigInt(proposalId), { type: 'u64' });
}

module.exports = {
  StellarSdk,
  readContractId,
  readProposalId,
  requireContractId,
  requireProposalId,
  rpcUrl,
  networkPassphrase,
  server,
  simulateRead,
  proposalIdScVal,
  usageExit,
};
