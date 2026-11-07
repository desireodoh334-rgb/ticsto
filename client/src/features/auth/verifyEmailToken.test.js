import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenFromSearch } from './verifyEmailToken.js';

const T = '6aeef7833b8b77e3b34783e5._LsuXM3pdq9HNuiZ-mbjTlBmJRj7viMBsGWDf4TDSjE';

test('reads ?token= whole: dots, dashes, underscores and capitals kept; leftovers removed', () => {
  assert.equal(tokenFromSearch(`?token=${T}`), T);
  assert.equal(tokenFromSearch(`?token=${encodeURIComponent(T)}`), T);
  assert.equal(tokenFromSearch(`?token=${T}.`), T);
  assert.equal(tokenFromSearch(`?token=%22${T}%22`), T);
  assert.equal(tokenFromSearch(`?token=${T.slice(0, 30)}%0A${T.slice(30)}`), T);
  assert.equal(tokenFromSearch('?other=1'), '');
  assert.equal(tokenFromSearch(''), '');
});
