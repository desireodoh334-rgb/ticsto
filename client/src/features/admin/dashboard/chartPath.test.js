import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monotonePath } from './chartPath.js';

// Samples every cubic segment of a path "M… C… C…" and returns, per segment,
// the lowest and highest y reached.
function segmentRanges(d) {
  const nums = d.match(/-?\d+(\.\d+)?(e-?\d+)?/g).map(Number);
  let [x0, y0] = nums;
  const out = [];
  for (let k = 2; k < nums.length; k += 6) {
    const [, c1y, , c2y, , y3] = nums.slice(k, k + 6);
    let lo = Infinity;
    let hi = -Infinity;
    for (let step = 0; step <= 100; step++) {
      const t = step / 100;
      const y = (1 - t) ** 3 * y0 + 3 * (1 - t) ** 2 * t * c1y + 3 * (1 - t) * t ** 2 * c2y + t ** 3 * y3;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    out.push({ from: y0, to: y3, lo, hi });
    [x0, y0] = [nums[k + 4], y3];
  }
  return out;
}

const SHAPES = {
  'a spike between quiet days': [0, 0, 100, 0, 0, 5, 0],
  'a slow rise then a jump': [1, 2, 3, 100, 101, 0, 0],
  'one busy day out of seven': [0, 0, 0, 0, 0, 0, 4200],
  'flat days': [7, 7, 7, 7],
  'zigzag': [10, 0, 10, 0, 10],
};

for (const [name, values] of Object.entries(SHAPES)) {
  test(`no overshoot or dip: ${name}`, () => {
    // In SVG, y grows downwards; the property is the same either way.
    const points = values.map((v, i) => ({ x: i * 50, y: 200 - v }));
    for (const seg of segmentRanges(monotonePath(points))) {
      const min = Math.min(seg.from, seg.to);
      const max = Math.max(seg.from, seg.to);
      assert.ok(seg.lo >= min - 1e-9 && seg.hi <= max + 1e-9, `segment ${seg.from}→${seg.to} reached ${seg.lo}..${seg.hi}`);
    }
  });
}

test('the highest point of the curve is the busiest day, and it never goes below zero', () => {
  const values = [0, 300, 50, 1200, 0, 0, 800];
  const points = values.map((v, i) => ({ x: i * 40, y: 1200 - v })); // y = 1200 - value
  const ranges = segmentRanges(monotonePath(points));
  // (within floating-point rounding)
  assert.ok(Math.abs(Math.min(...ranges.map((r) => r.lo))) < 1e-9, 'peak = 1200 exactly');
  assert.ok(Math.max(...ranges.map((r) => r.hi)) <= 1200 + 1e-9, 'never below a value of zero');
});
