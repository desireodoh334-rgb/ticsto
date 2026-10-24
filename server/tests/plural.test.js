import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plural } from '../src/utils/plural.js';

test('one hour, many hours', () => {
  assert.equal(plural(1, 'hour'), '1 hour');
  assert.equal(plural(48, 'hour'), '48 hours');
  assert.equal(plural(0, 'order'), '0 orders');
  assert.equal(plural(1, 'unpaid order'), '1 unpaid order');
});
