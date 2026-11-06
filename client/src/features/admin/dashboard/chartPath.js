// Smooth line for the sales chart using monotone cubic interpolation
// (Steffen, 1990; the same idea as d3's curveMonotoneX). Between two points
// the curve never goes above the higher one or below the lower one, so it
// can't overshoot the busiest day or dip below zero, and every peak is
// exactly a real day's value.
const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);

export function monotoneTangents(points) {
  const n = points.length;
  const h = points.slice(1).map((p, i) => p.x - points[i].x);
  const s = points.slice(1).map((p, i) => (h[i] ? (p.y - points[i].y) / h[i] : 0));
  return points.map((_, i) => {
    if (i === 0) return s[0] ?? 0;
    if (i === n - 1) return s[n - 2] ?? 0;
    const p = (s[i - 1] * h[i] + s[i] * h[i - 1]) / (h[i - 1] + h[i]);
    return (sign(s[i - 1]) + sign(s[i])) * Math.min(Math.abs(s[i - 1]), Math.abs(s[i]), 0.5 * Math.abs(p));
  });
}

// SVG path: M x0,y0 then one cubic Bézier per segment.
export function monotonePath(points) {
  if (points.length < 2) return '';
  const m = monotoneTangents(points);
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const third = (points[i + 1].x - points[i].x) / 3;
    d += ` C${points[i].x + third},${points[i].y + m[i] * third} ${points[i + 1].x - third},${points[i + 1].y - m[i + 1] * third} ${points[i + 1].x},${points[i + 1].y}`;
  }
  return d;
}
