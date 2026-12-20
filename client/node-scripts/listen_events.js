#!/usr/bin/env node
'use strict';

/**
 * Listen to contract events emitted by the Soroban Upgrade Manager.
 *
 * The contract (see contracts/upgrade-manager/src/governance.rs) publishes an
 * event for every state transition. Every event has two Symbol topics (a
 * subject and an action, e.g. ("proposal", "created")) plus a data payload.
 *
 * This script polls the RPC endpoint's getEvents method in a loop, decodes the
 * topic Symbols and the data payload, and prints a human-readable description
 * of every event it has not printed before.
 *
 * Configuration (environment variables):
 *   RPC_URL     - Soroban RPC endpoint. Default: public testnet RPC.
 *   CONTRACT_ID - Contract ID (strkey "C...") of the deployed upgrade manager.
 *                 Default: the testnet deployment recorded in README.md.
 *   POLL_MS     - Poll interval in milliseconds. Default: 5000.
 *   LOOKBACK_LEDGERS - How many recent ledgers to scan on startup. Default: 200.
 *
 * Usage:
 *   npm install   (run once, inside client/)
 *   node node-scripts/listen_events.js
 *
 * Stop with Ctrl-C.
 */

const sdk = require('@stellar/stellar-sdk');

const RPC_URL = process.env.RPC_URL || 'https://soroban-testnet.stellar.org';
const CONTRACT_ID =
  process.env.CONTRACT_ID ||
  'CCSOYARHTTTE6I5WT27EHGQEHZZMNI6KNT6SCTWDYIK6TDJ3HA3RLYDW';
const POLL_MS = Number(process.env.POLL_MS || 5000);
const LOOKBACK_LEDGERS = Number(process.env.LOOKBACK_LEDGERS || 200);

// ProposalStatus is a Rust enum with unit variants, so it crosses the boundary
// as the variant index encoded in a scvU32. Order must match types.rs.
const STATUS_NAMES = ['Active', 'Queued', 'Executed', 'Cancelled', 'Defeated'];

/** Convert any decoded ScVal payload element into a printable value. */
function pretty(value) {
  if (typeof value === 'bigint') return value.toString();
  if (value === null || value === undefined) return String(value);
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return Buffer.from(value).toString('hex');
  }
  if (Array.isArray(value)) return value.map(pretty);
  return value;
}

function shortId(address) {
  if (typeof address !== 'string') return pretty(address);
  return address.length > 18
    ? `${address.slice(0, 10)}…${address.slice(-6)}`
    : address;
}

/**
 * Turn one decoded payload into a human-readable sentence.
 * `parts` is the native decoding of the event's data ScVal (a Vec -> array).
 */
const DESCRIBERS = {
  'proposal/created': (p) =>
    `proposal #${pretty(p[0])} created by ${shortId(p[1])} targeting ` +
    `${shortId(p[2])} with new WASM hash ${pretty(p[3])}`,

  'vote/cast': (p) =>
    `${shortId(p[1])} voted ${p[2] ? 'YES' : 'NO'} on proposal #${pretty(p[0])}` +
    ` (vote weight ${pretty(p[3])})`,

  'proposal/finalized': (p) =>
    `proposal #${pretty(p[0])} finalized with status ` +
    `${STATUS_NAMES[pretty(p[1])] ?? pretty(p[1])}`,

  'proposal/cancelled': (p) =>
    `proposal #${pretty(p[0])} cancelled by admin ${shortId(p[1])}`,

  'proposal/executed': (p) => `proposal #${pretty(p[0])} executed`,

  'contract/init': (p) => `contract initialized with admin ${shortId(p[0])}`,

  'config/updated': (p) => `config updated by ${shortId(p[0])}`,

  'admin/transfer': (p) =>
    `admin transferred from ${shortId(p[0])} to ${shortId(p[1])}`,

  'delegat/delegated': (p) =>
    `voter ${shortId(p[0])} delegated their vote to ${shortId(p[1])}`,

  'delegat/revoked': (p) => `voter ${shortId(p[0])} revoked their delegation`,
};

/** Readable name for the two-symbol topic pair, e.g. "vote/cast". */
function eventName(topicScVals) {
  return topicScVals
    .map((scv) => {
      try {
        return sdk.scValToNative(scv);
      } catch {
        try {
          return String(scv.switch().name);
        } catch {
          return '?';
        }
      }
    })
    .join('/');
}

function decodeData(dataScVal) {
  try {
    return sdk.scValToNative(dataScVal);
  } catch (err) {
    return `<undecodable payload: ${err.message}>`;
  }
}

function printEvent(ev) {
  const key = eventName(ev.topic);
  const parts = decodeData(ev.value);
  const describer = DESCRIBERS[key];
  const description = describer
    ? describer(Array.isArray(parts) ? parts : [parts])
    : `unknown event ${key} with payload ${JSON.stringify(pretty(parts))}`;
  const time = ev.ledgerClosedAt || '';
  console.log(
    `[ledger ${ev.ledger}${time ? ` @ ${time}` : ''}] ${key} :: ${description} ` +
      `(tx ${ev.txHash})`
  );
}

async function main() {  const server = new sdk.rpc.Server(RPC_URL);

  const latest = await server.getLatestLedger();
  const latestLedger = latest.sequence ?? latest.latestLedger ?? latest.ledger;
  const startLedger = Math.max(1, latestLedger - LOOKBACK_LEDGERS);

  console.error(`listening for events from contract ${CONTRACT_ID}`);
  console.error(`rpc ${RPC_URL} (latest ledger ${latestLedger})`);
  console.error(`starting scan at ledger ${startLedger}; polling every ${POLL_MS} ms`);

  const filters = [{ type: 'contract', contractIds: [CONTRACT_ID] }];
  let cursor;
  const seen = new Set();

  for (;;) {
    let response;
    try {
      response = await server.getEvents(
        cursor
          ? { filters, cursor, limit: 100 }
          : { filters, startLedger, limit: 100 }
      );
    } catch (err) {
      console.error(`getEvents failed: ${err.message}`);
    }

    if (response) {
      for (const ev of response.events) {
        if (seen.has(ev.id)) continue; // cursor pages can overlap at ledger edges
        seen.add(ev.id);
        printEvent(ev);
      }
      cursor = response.cursor || cursor;
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.stack || err.message || err);
    process.exit(1);
  });
}

module.exports = { printEvent, eventName, decodeData, pretty };

