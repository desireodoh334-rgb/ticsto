import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRequestId } from './requestId.js';

test('a new id every time, long enough for the server (8 to 100 characters)', () => {
  const ids = new Set(Array.from({ length: 50 }, newRequestId));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.ok(id.length >= 8 && id.length <= 100);
});
