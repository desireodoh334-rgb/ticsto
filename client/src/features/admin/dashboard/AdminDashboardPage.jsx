import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Flag,
  Landmark,
  Minus,
  Package,
  Percent,
  Scale,
  ShieldCheck,
  Sparkles,
  Store,
  Trophy,
  TrendingDown,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import Alert from '../../../components/Alert.jsx';
import { api, errorText } from '../../../api/client.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { changeLabel, greeting, naira } from './format.js';
import SalesChart from './SalesChart.jsx';
import StatusDonut from './StatusDonut.jsx';
import { useCountUp } from './useCountUp.js';
import styles from './Dashboard.module.css';
import { plural } from '../../../utils/plural.js';

export const RANGES = [
  { value: 'today', label: 'Today', period: 'yesterday' },
  { value: '7d', label: '7 days', period: 'previous 7 days' },
  { value: '30d', label: '30 days', period: 'previous 30 days' },
];

const KPIS = [
  { key: 'sales', label: 'Sales', hint: 'Paid orders', icon: Wallet, tone: 'brand' },
  { key: 'commission', label: 'Commission', hint: 'TICSTO earned', icon: Percent, tone: 'violet' },
  { key: 'escrow', label: 'In escrow', hint: 'Held right now', icon: ShieldCheck, tone: 'blue' },
  { key: 'paidOut', label: 'Paid out', hint: 'Sent to sellers', icon: Landmark, tone: 'green' },
];

export const NEEDS = [
  { key: 'shops', label: 'Shops to approve', to: '/admin/shops', icon: Store },
  { key: 'products', label: 'Products to approve', to: '/admin/products', icon: Package },
  { key: 'disputes', label: 'Open disputes', to: '/admin/disputes', icon: Scale },
  { key: 'reports', label: 'Listing reports', to: '/admin/reports', icon: Flag },
  { key: 'payoutAccounts', label: 'Payout accounts to review', to: '/admin/payouts', icon: UserCheck },
  { key: 'payoutRuns', label: 'Payout runs to approve', to: '/admin/payouts', icon: CalendarClock },
];

function ChangeBadge({ pct, period }) {
  const c = changeLabel(pct);
  const Icon = c.direction === 'up' ? TrendingUp : c.direction === 'down' ? TrendingDown : c.direction === 'new' ? Sparkles : Minus;
  return (
    <p className={styles.change}>
      <span className={`${styles.badge} ${styles[`badge_${c.direction}`]}`}>
        <Icon aria-hidden="true" size={14} strokeWidth={2.5} />
        <span aria-hidden="true">{c.text}</span>
        <span className="visually-hidden">{c.words}</span>
      </span>
      <span className={styles.vs}>vs {period}</span>
    </p>
  );
}

function KpiCard({ kpi, figure, period, note }) {
  const value = useCountUp(figure.valueMinor);
  const Icon = kpi.icon;
  return (
    <article className={styles.card} aria-labelledby={`kpi-${kpi.key}`}>
      <div className={styles.kpiTop}>
        <span className={`${styles.iconTile} ${styles[`tone_${kpi.tone}`]}`}>
          <Icon aria-hidden="true" size={20} />
        </span>
        <div>
          <h3 id={`kpi-${kpi.key}`} className={styles.kpiLabel}>
            {kpi.label}
          </h3>
          <p className={styles.kpiHint}>{kpi.hint}</p>
        </div>
      </div>
      <p className={`${styles.kpiValue} ${styles.num}`}>
        <span aria-hidden="true">{naira(value)}</span>
        <span className="visually-hidden">{naira(figure.valueMinor)}</span>
      </p>
      <ChangeBadge pct={figure.changePct} period={period} />
      {note && (
        <p className={styles.kpiNote}>
          <AlertTriangle aria-hidden="true" size={14} />
          <span>{note}</span>
        </p>
      )}
    </article>
  );
}

function TopShops({ shops }) {
  if (!shops.length) {
    return (
      <div className={styles.empty}>
        <Trophy aria-hidden="true" />
        <p>
          <strong>No sales yet in this period.</strong>
          <br />
          The best-selling shops will be ranked here.
        </p>
      </div>
    );
  }
  const top = shops[0].totalMinor || 1;
  return (
    <ol className={styles.ranking}>
      {shops.map((s, i) => (
        <li key={s.id}>
          <span className={`${styles.rank} ${i === 0 ? styles.rankFirst : ''}`} aria-hidden="true">
            {i + 1}
          </span>
          <div className={styles.rankBody}>
            <div className={styles.rankRow}>
              <Link to={`/admin/shops/${s.id}`} className={styles.rankName}>
                {s.name}
              </Link>
              <strong className={styles.num}>{naira(s.totalMinor)}</strong>
            </div>
            <div className={styles.bar} aria-hidden="true">
              <span style={{ width: `${Math.max(4, (s.totalMinor / top) * 100)}%` }} />
            </div>
            <p className={styles.rankMeta}>
              {s.orders} order{s.orders === 1 ? '' : 's'}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function NeedsYou({ counts }) {
  return (
    <ul className={styles.needs}>
      {NEEDS.map((n) => {
        const count = counts[n.key] ?? 0;
        const Icon = count > 0 ? n.icon : CheckCircle2;
        return (
          <li key={n.key}>
            <Link to={n.to} className={`${styles.needCard} ${count > 0 ? styles.needBusy : styles.needClear}`}>
              <span className={styles.needIcon}>
                <Icon aria-hidden="true" size={20} />
                {count > 0 && <span className={styles.dot} aria-hidden="true" />}
              </span>
              <span className={`${styles.needCount} ${styles.num}`}>{count}</span>
              <span className={styles.needLabel}>{n.label}</span>
              <span className={styles.needState}>
                {count > 0 ? (
                  <>
                    Review <ArrowRight aria-hidden="true" size={14} />
                  </>
                ) : (
                  'All clear'
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true">
      <p role="status" className="visually-hidden">
        Loading the dashboard…
      </p>
      <div className={styles.kpis}>
        {KPIS.map((k) => (
          <div key={k.key} className={`${styles.card} ${styles.skeletonCard}`}>
            <span className={`${styles.skel} ${styles.skelTile}`} />
            <span className={`${styles.skel} ${styles.skelLine}`} />
            <span className={`${styles.skel} ${styles.skelBig}`} />
          </div>
        ))}
      </div>
      <div className={styles.split}>
        <div className={`${styles.card} ${styles.skelChart}`}>
          <span className={styles.skel} />
        </div>
        <div className={`${styles.card} ${styles.skelChart}`}>
          <span className={styles.skel} />
        </div>
      </div>
    </div>
  );
}

// The escrow figure is counted from orders; the ledger's escrow balance
// should match it. If not, a ledger entry is missing somewhere.
function escrowNote(checks) {
  const diff = checks?.escrowDifferenceMinor ?? 0;
  const orders = checks?.escrowMismatchedOrders ?? 0;
  if (diff) return `The ledger’s escrow balance is ${naira(Math.abs(diff))} ${diff > 0 ? 'higher' : 'lower'}. Run npm run check:escrow in server/ to see which orders.`;
  if (orders) return `The daily check found ${plural(orders, 'order')} whose escrow doesn’t match the ledger. Run npm run check:escrow in server/ to see which.`;
  return null;
}

// Admin dashboard (step 10): /admin.
export default function AdminDashboardPage() {
  const { user } = useAuth();
  const [range, setRange] = useState('7d');
  const [state, setState] = useState({ loading: true });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    api(`/admin/dashboard?range=${range}`)
      .then((d) => setState({ data: d }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [range]);
  useEffect(load, [load]);

  const d = state.data;
  const period = RANGES.find((r) => r.value === range).period;
  const firstName = (user?.name ?? '').trim().split(/\s+/)[0];
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className={styles.page}>
      <title>Dashboard · TICSTO</title>
      <header className={styles.hero}>
        <div>
          <h1 className={styles.greeting}>
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className={styles.date}>{today}</p>
        </div>
        <div className={styles.pills} role="group" aria-label="Show figures for">
          {RANGES.map((r) => (
            <button key={r.value} type="button" className={styles.pill} aria-pressed={range === r.value} onClick={() => setRange(r.value)}>
              {r.label}
            </button>
          ))}
        </div>
      </header>

      {state.error && (
        <Alert variant="error" title={state.error}>
          <button type="button" className="btn btn-secondary" onClick={load}>
            Try again
          </button>
        </Alert>
      )}
      {state.loading && !d && <Skeleton />}

      {d && (
        <div className={state.loading ? styles.refreshing : undefined} aria-busy={state.loading || undefined}>
          <section aria-labelledby="money">
            <h2 id="money" className="visually-hidden">
              Money
            </h2>
            <div className={styles.kpis}>
              {KPIS.map((k) => (
                <KpiCard key={k.key} kpi={k} figure={d.money[k.key]} period={period} note={k.key === 'escrow' ? escrowNote(d.checks) : null} />
              ))}
            </div>
          </section>

          <ul className={styles.chips} aria-label="New people">
            <li className={styles.chip}>
              <UserPlus aria-hidden="true" size={16} /> <strong className={styles.num}>{d.people.newBuyers}</strong> new buyer{d.people.newBuyers === 1 ? '' : 's'}
            </li>
            <li className={styles.chip}>
              <Users aria-hidden="true" size={16} /> <strong className={styles.num}>{d.people.newSellers}</strong> new seller{d.people.newSellers === 1 ? '' : 's'}
            </li>
            <li className={styles.chip}>
              <Banknote aria-hidden="true" size={16} /> <strong className={styles.num}>{d.orders.total}</strong> order{d.orders.total === 1 ? '' : 's'} placed
            </li>
          </ul>

          <div className={styles.split}>
            <section className={styles.card} aria-labelledby="sales-over-time">
              <h2 id="sales-over-time" className={styles.cardTitle}>
                Sales over time
              </h2>
              <SalesChart points={d.salesByDay} />
            </section>
            <section className={styles.card} aria-labelledby="orders-by-status">
              <h2 id="orders-by-status" className={styles.cardTitle}>
                Orders by status
              </h2>
              <StatusDonut byStatus={d.orders.byStatus} total={d.orders.total} />
            </section>
          </div>

          <div className={styles.split}>
            <section className={styles.card} aria-labelledby="needs-you">
              <h2 id="needs-you" className={styles.cardTitle}>
                Needs you
              </h2>
              <NeedsYou counts={d.needsYou} />
            </section>
            <section className={styles.card} aria-labelledby="top-shops">
              <h2 id="top-shops" className={styles.cardTitle}>
                Top shops
              </h2>
              <TopShops shops={d.topShops} />
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
