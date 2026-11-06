import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { api } from '../../../api/client.js';
import AdminDashboardPage from './AdminDashboardPage.jsx';

vi.mock('../../../api/client.js', () => ({ api: vi.fn(), errorText: (err) => err.message }));
vi.mock('../../../context/AuthContext.jsx', () => ({ useAuth: () => ({ user: { name: 'Ada Okafor', role: 'admin' } }) }));

const days = (n, values = []) =>
  Array.from({ length: n }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, totalMinor: values[i] ?? 0, orders: values[i] ? 1 : 0 }));

const DATA = {
  range: '7d',
  currency: 'NGN',
  money: {
    sales: { valueMinor: 300_000, previousMinor: 200_000, changePct: 50 },
    commission: { valueMinor: 15_000, previousMinor: 20_000, changePct: -25 },
    escrow: { valueMinor: 120_000, previousMinor: 120_000, changePct: 0 },
    paidOut: { valueMinor: 90_000, previousMinor: 0, changePct: null },
  },
  orders: { byStatus: { paid: 2, shipped: 1, delivered: 0, completed: 3, disputed: 1, cancelledRefunded: 1 }, total: 8 },
  people: { newBuyers: 4, newSellers: 1 },
  salesByDay: days(7, [0, 100_000, 0, 200_000]),
  topShops: [
    { id: 'a1', name: 'Ada Fabrics', totalMinor: 200_000, orders: 1 },
    { id: 'b2', name: 'Bola Shoes', totalMinor: 100_000, orders: 1 },
  ],
  needsYou: { shops: 2, products: 0, disputes: 1, reports: 0, payoutAccounts: 0, payoutRuns: 1 },
  checks: { escrowLedgerMinor: 120_000, escrowDifferenceMinor: 0 },
};

const EMPTY = {
  ...DATA,
  money: Object.fromEntries(Object.keys(DATA.money).map((k) => [k, { valueMinor: 0, previousMinor: 0, changePct: 0 }])),
  orders: { byStatus: { paid: 0, shipped: 0, delivered: 0, completed: 0, disputed: 0, cancelledRefunded: 0 }, total: 0 },
  people: { newBuyers: 0, newSellers: 0 },
  salesByDay: days(7),
  topShops: [],
  needsYou: { shops: 0, products: 0, disputes: 0, reports: 0, payoutAccounts: 0, payoutRuns: 0 },
};

const show = () =>
  render(
    <MemoryRouter>
      <AdminDashboardPage />
    </MemoryRouter>
  );

beforeEach(() => api.mockReset());
afterEach(cleanup);

describe('admin dashboard', () => {
  test('shows skeletons while loading, then the dashboard', async () => {
    let resolve;
    api.mockReturnValue(new Promise((r) => (resolve = r)));
    const { container } = show();
    expect(screen.getByRole('status')).toHaveProperty('textContent', 'Loading the dashboard…');
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('heading', { name: 'Sales over time' })).toBeNull();
    resolve(DATA);
    expect(await screen.findByRole('heading', { name: 'Sales over time' })).toBeTruthy();
    expect(screen.queryByText('Loading the dashboard…')).toBeNull();
  });

  test('renders the figures, charts, top shops and chips', async () => {
    api.mockResolvedValue(DATA);
    show();
    expect(await screen.findByRole('heading', { name: 'Sales over time' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^Good (morning|afternoon|evening), Ada$/);

    const sales = screen.getByRole('article', { name: 'Sales' });
    expect(within(sales).getAllByText('₦3,000.00').length).toBeGreaterThan(0);
    expect(within(sales).getByText('Up 50%')).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Commission' })).getByText('Down 25%')).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'In escrow' })).getByText('No change')).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Paid out' })).getByText('New this period')).toBeTruthy();

    expect(screen.getByRole('img', { name: /Sales over time, 7 days: ₦3,000.00 in total/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: /Orders by status, 8 in total: Paid 2, Shipped 1, .*Completed 3/ })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Sales by day' })).toBeTruthy();

    const ranking = screen.getByRole('region', { name: 'Top shops' });
    const shops = within(ranking).getAllByRole('link').map((a) => a.textContent);
    expect(shops).toEqual(['Ada Fabrics', 'Bola Shoes']);
    expect(screen.getByText(/new buyers/).textContent).toMatch(/4 new buyers/);
    expect(screen.getByText(/new seller$/).textContent).toMatch(/1 new seller/);
  });

  test('warns on the escrow card when the ledger doesn’t match the orders', async () => {
    api.mockResolvedValue({ ...DATA, checks: { escrowLedgerMinor: 6_525_000, escrowDifferenceMinor: 2_325_000 } });
    show();
    const card = await screen.findByRole('article', { name: 'In escrow' });
    expect(card.textContent).toContain('The ledger’s escrow balance is ₦23,250.00 higher. Run npm run check:escrow');
    cleanup();
    api.mockResolvedValue(DATA);
    show();
    expect((await screen.findByRole('article', { name: 'In escrow' })).textContent).not.toContain('ledger');
  });

  test('friendly empty states when there is nothing yet', async () => {
    api.mockResolvedValue(EMPTY);
    show();
    expect(await screen.findByText('No orders in this period.')).toBeTruthy();
    expect(screen.getAllByText('No sales yet in this period.')).toHaveLength(2); // chart and top shops
    expect(screen.getAllByText('All clear')).toHaveLength(6);
    expect(screen.queryByRole('img', { name: /Sales over time/ })).toBeNull();
  });

  test('switching the range fetches that range', async () => {
    api.mockResolvedValue(DATA);
    show();
    await screen.findByRole('heading', { name: 'Sales over time' });
    expect(api).toHaveBeenLastCalledWith('/admin/dashboard?range=7d');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '30 days' }));
    await waitFor(() => expect(api).toHaveBeenLastCalledWith('/admin/dashboard?range=30d'));
    expect(screen.getByRole('button', { name: '30 days' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '7 days' }).getAttribute('aria-pressed')).toBe('false');
    await user.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(api).toHaveBeenLastCalledWith('/admin/dashboard?range=today'));
  });

  test('“Needs you” cards link to their admin pages and show what needs doing', async () => {
    api.mockResolvedValue(DATA);
    show();
    await screen.findByRole('heading', { name: 'Needs you' });
    const expected = {
      'Shops to approve': ['/admin/shops', '2', 'Review'],
      'Products to approve': ['/admin/products', '0', 'All clear'],
      'Open disputes': ['/admin/disputes', '1', 'Review'],
      'Listing reports': ['/admin/reports', '0', 'All clear'],
      'Payout accounts to review': ['/admin/payouts', '0', 'All clear'],
      'Payout runs to approve': ['/admin/payouts', '1', 'Review'],
    };
    for (const [label, [href, count, state]] of Object.entries(expected)) {
      const link = screen.getByRole('link', { name: new RegExp(label) });
      expect(link.getAttribute('href')).toBe(href);
      expect(link.textContent).toContain(count);
      expect(link.textContent).toContain(state);
    }
  });

  test('shows the error with a way to try again', async () => {
    api.mockRejectedValueOnce(new Error('Something went wrong. Please try again.')).mockResolvedValueOnce(DATA);
    show();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Sales over time' })).toBeTruthy();
  });
});
