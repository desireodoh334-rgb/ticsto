import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterVerifyError, RETRY_DELAYS_MS } from './verifyRetry.js';

const network = { status: 0 };
const provider = { status: 502 };
const wrongOrder = { status: 400 };

test('a paid order never shows an error, whatever the check returned', () => {
  for (const err of [network, provider, wrongOrder]) assert.equal(afterVerifyError(err, { status: 'paid' }, 0), 'paid');
});

test('network and provider failures retry, then settle on "checking", never "error"', () => {
  for (const err of [network, provider]) {
    for (let a = 0; a < RETRY_DELAYS_MS.length; a++) assert.equal(afterVerifyError(err, { status: 'awaiting_payment' }, a), 'retry');
    assert.equal(afterVerifyError(err, { status: 'awaiting_payment' }, RETRY_DELAYS_MS.length), 'checking');
    assert.equal(afterVerifyError(err, null, 0), 'retry', 'also when the order couldn’t be loaded');
  }
});

test('a final answer from the server is shown as an error', () => {
  assert.equal(afterVerifyError(wrongOrder, { status: 'awaiting_payment' }, 0), 'error');
});
