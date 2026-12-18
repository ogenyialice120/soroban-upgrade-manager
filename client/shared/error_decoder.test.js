'use strict';

// Minimal self-contained check for client/shared/error_decoder.js.
// Run with: node client/shared/error_decoder.test.js

const assert = require('assert');
const { decodeError, ERRORS } = require('./error_decoder');

assert.strictEqual(Object.keys(ERRORS).length, 19, 'all 19 codes must be mapped');
for (let code = 1; code <= 19; code += 1) {
  assert.ok(ERRORS[code], `code ${code} present`);
  assert.ok(decodeError(code).includes(ERRORS[code].name), `code ${code} names the error`);
}

assert.ok(decodeError(3).includes('ProposalNotFound'));
assert.ok(decodeError(3).includes('valid proposal ID'), 'code 3 includes the fix');
assert.ok(
  decodeError(8).includes('never returned'),
  'ProposalDefeated (8) must be documented as never returned'
);
assert.ok(decodeError(99).includes('Unknown'), 'unknown codes are reported as unknown');
assert.ok(decodeError('7').includes('TimelockNotExpired'), 'string codes are coerced');

console.log('error_decoder: all checks passed');
