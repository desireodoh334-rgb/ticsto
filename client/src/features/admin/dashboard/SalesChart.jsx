import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { longDay, naira, nairaCompact, niceMax, shortDay } from './format.js';
import styles from './Dashboard.module.css';

const HEIGHT = 260;
const PAD = { top: 16, right: 16, bottom: 32, left: 64 };

// Monotone cubic curve through the points (no overshoot below zero).
function smoothPath(points) {
  if (points.length < 2) return '';
  const n = points.length;
  const dx = points.slice(1).map((p, i) => p.x - points[i].x);
  const slope = points.slice(1).map((p, i) => (p.y - points[i].y) / dx[i]);
  const m = points.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    return slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  });
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${points[i].x + h},${points[i].y + m[i] * h} ${points[i + 1].x - h},${points[i + 1].y - m[i + 1] * h} ${points[i + 1].x},${points[i + 1].y}`;
  }
  return d;
}

// Sales over time: an area chart in brand red, hand-built in SVG (no chart
// library). Hover, or focus it and use the arrow keys, to read each day.
export default function SalesChart({ points }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState(null);
  const gradientId = useId().replace(/:/g, '');

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const data = useMemo(() => (points.length === 1 ? [points[0], points[0]] : points), [points]);
  const max = niceMax(Math.max(...points.map((p) => p.totalMinor), 0));
  const innerW = width - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i) => PAD.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v) => PAD.top + innerH - (v / max) * innerH;
  const coords = data.map((p, i) => ({ x: x(i), y: y(p.totalMinor) }));
  const line = smoothPath(coords);
  const area = line && `${line} L${coords.at(-1).x},${PAD.top + innerH} L${coords[0].x},${PAD.top + innerH} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const labelEvery = points.length > 14 ? Math.ceil(points.length / 7) : 1;
  const total = points.reduce((n, p) => n + p.totalMinor, 0);
  const shown = active != null ? Math.min(active, points.length - 1) : null;

  if (total === 0) {
    return (
      <div className={styles.empty}>
        <BarChart3 aria-hidden="true" />
        <p>
          <strong>No sales yet in this period.</strong>
          <br />
          Paid orders will draw the chart here.
        </p>
      </div>
    );
  }

  function pick(clientX) {
    const rect = wrapRef.current.getBoundingClientRect();
    const rel = ((clientX - rect.left) / rect.width) * width - PAD.left;
    setActive(Math.max(0, Math.min(points.length - 1, Math.round((rel / innerW) * (points.length - 1)))));
  }
  function onKey(e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? 1 : -1;
      setActive((a) => Math.max(0, Math.min(points.length - 1, (a ?? (step > 0 ? -1 : points.length)) + step)));
    } else if (e.key === 'Escape') setActive(null);
  }

  const tip = shown != null ? { point: points[shown], cx: points.length === 1 ? x(0) : x(shown), cy: y(points[shown].totalMinor) } : null;

  return (
    <div className={styles.chartOuter}>
    <div
      ref={wrapRef}
      className={styles.chartWrap}
      role="img"
      tabIndex={0}
      aria-label={`Sales over time, ${points.length === 1 ? 'today' : `${points.length} days`}: ${naira(total)} in total. Use the left and right arrow keys to read each day.`}
      onMouseMove={(e) => pick(e.clientX)}
      onMouseLeave={() => setActive(null)}
      onKeyDown={onKey}
      onBlur={() => setActive(null)}
    >
      <svg width="100%" height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-brand)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-brand)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--color-chart-grid)" />
            <text x={PAD.left - 10} y={y(t)} dy="0.32em" textAnchor="end" className={styles.axis}>
              {nairaCompact(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) =>
          i % labelEvery === 0 || i === points.length - 1 ? (
            <text key={p.date} x={points.length === 1 ? x(0) : x(i)} y={HEIGHT - 8} textAnchor="middle" className={styles.axis}>
              {shortDay(p.date)}
            </text>
          ) : null
        )}
        <path d={area} fill={`url(#${gradientId})`} />
        <path d={line} fill="none" stroke="var(--color-brand)" strokeWidth="2.5" strokeLinecap="round" />
        {tip && (
          <g>
            <line x1={tip.cx} x2={tip.cx} y1={PAD.top} y2={PAD.top + innerH} stroke="var(--color-border-strong)" strokeDasharray="4 4" />
            <circle cx={tip.cx} cy={tip.cy} r="6" fill="var(--color-surface)" stroke="var(--color-brand)" strokeWidth="3" />
          </g>
        )}
      </svg>
      {tip && (
        <div className={styles.tooltip} style={{ left: `${(tip.cx / width) * 100}%`, top: tip.cy }} aria-hidden="true">
          <span className={styles.tooltipDate}>{longDay(tip.point.date)}</span>
          <strong className={styles.num}>{naira(tip.point.totalMinor)}</strong>
          <span className={styles.tooltipDate}>
            {tip.point.orders} order{tip.point.orders === 1 ? '' : 's'}
          </span>
        </div>
      )}
    </div>
      {/* Read out by screen readers as the arrow keys move (the chart itself is one image). */}
      <p className="visually-hidden" aria-live="polite">
        {tip ? `${longDay(tip.point.date)}: ${naira(tip.point.totalMinor)}, ${tip.point.orders} order${tip.point.orders === 1 ? '' : 's'}` : ''}
      </p>
      <table className="visually-hidden">
        <caption>Sales by day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Sales</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.date}>
              <td>{longDay(p.date)}</td>
              <td>{naira(p.totalMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
