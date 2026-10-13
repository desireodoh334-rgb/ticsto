import { Route, Routes } from 'react-router';
import Layout from '../components/layout/Layout.jsx';
import AreaLayout from '../components/layout/AreaLayout.jsx';
import PageShell from '../components/PageShell.jsx';
import HomePage from '../features/home/HomePage.jsx';
import NotFoundPage from '../features/home/NotFoundPage.jsx';
import LoginPage from '../features/auth/LoginPage.jsx';
import RegisterPage from '../features/auth/RegisterPage.jsx';
import AccountOverview from '../features/buyer/AccountOverview.jsx';
import ProfilePage from '../features/buyer/ProfilePage.jsx';
import RequireAuth from './RequireAuth.jsx';
import { ADMIN_LINKS, BUYER_LINKS, SELLER_LINKS } from './areas.js';

// Shells inside an area sit in the area's own container.
const AreaShell = (props) => <PageShell contained={false} {...props} />;

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />

        {/* Public */}
        <Route path="products" element={<PageShell title="Shop" description="Browse approved products from TICSTO sellers." step={4} />} />
        <Route path="products/:slug" element={<PageShell title="Product" step={4} />} />
        <Route path="shops/:slug" element={<PageShell title="Shop profile" step={3} />} />
        <Route path="cart" element={<PageShell title="Your cart" step={5} />} />
        <Route path="checkout" element={<PageShell title="Checkout" step={5} />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />

        {/* Buyer area: any signed-in user */}
        <Route element={<RequireAuth />}>
          <Route path="account" element={<AreaLayout title="My account" links={BUYER_LINKS} />}>
            <Route index element={<AccountOverview />} />
            <Route path="orders" element={<AreaShell title="My orders" step={7} />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>
        </Route>

        {/* Seller area: the dashboard is where any signed-in user applies to sell
            (step 3); the rest needs an approved shop. */}
        <Route element={<RequireAuth />}>
          <Route path="seller" element={<AreaLayout title="Seller" links={SELLER_LINKS} />}>
            <Route index element={<AreaShell title="Seller dashboard" description="Apply to sell, then manage your shop, products, orders and payouts." step={3} />} />
            <Route element={<RequireAuth roles={['seller']} />}>
              <Route path="shop" element={<AreaShell title="Shop" step={3} />} />
              <Route path="products" element={<AreaShell title="Products" step={4} />} />
              <Route path="orders" element={<AreaShell title="Orders" step={7} />} />
              <Route path="payouts" element={<AreaShell title="Payouts" step={8} />} />
            </Route>
          </Route>
        </Route>

        {/* Admin area */}
        <Route element={<RequireAuth roles={['admin']} />}>
          <Route path="admin" element={<AreaLayout title="Admin" links={ADMIN_LINKS} />}>
            <Route index element={<AreaShell title="Admin dashboard" step={10} />} />
            <Route path="shops" element={<AreaShell title="Shop approvals" step={3} />} />
            <Route path="products" element={<AreaShell title="Product approvals" step={4} />} />
            <Route path="orders" element={<AreaShell title="Orders" step={7} />} />
            <Route path="payouts" element={<AreaShell title="Payouts" step={8} />} />
            <Route path="disputes" element={<AreaShell title="Disputes" step={9} />} />
            <Route path="reports" element={<AreaShell title="Listing reports" step={9} />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
