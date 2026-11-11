import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAME_MISMATCH_TEXT, NAME_UNCHECKED_TEXT, payoutAccountText } from './payoutAccountText.js';

test('an approved account says "Name checked" only after a true match; otherwise "Approved"', () => {
  assert.match(payoutAccountText({ review: 'verified', nameCheck: 'match' }), /^Name checked\./);
  for (const nameCheck of ['unchecked', 'mismatch', null, undefined]) {
    const text = payoutAccountText({ review: 'verified', nameCheck });
    assert.match(text, /^Approved\./, String(nameCheck));
    assert.doesNotMatch(text, /check/i);
  }
});

test('accounts waiting for review never show a name', () => {
  assert.equal(payoutAccountText({ review: 'name_mismatch', nameCheck: 'mismatch' }), NAME_MISMATCH_TEXT);
  assert.equal(payoutAccountText({ review: 'changed', nameCheck: 'unchecked' }), NAME_UNCHECKED_TEXT);
  assert.match(payoutAccountText({ review: 'changed', nameCheck: 'match' }), /on hold until TICSTO approves/);
  assert.match(payoutAccountText({ review: 'unverified', nameCheck: null }), /before your first payout/);
});
