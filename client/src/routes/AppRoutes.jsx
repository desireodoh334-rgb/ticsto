import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import Layout from '../components/layout/Layout.jsx';
import AreaLayout from '../components/layout/AreaLayout.jsx';
import HomePage from '../features/home/HomePage.jsx';
import NotFoundPage from '../features/home/NotFoundPage.jsx';
import LoginPage from '../features/auth/LoginPage.jsx';
import RegisterPage from '../features/auth/RegisterPage.jsx';
import VerifyEmailPage from '../features/auth/VerifyEmailPage.jsx';
import AccountOverview from '../features/buyer/AccountOverview.jsx';
import ProfilePage from '../features/buyer/ProfilePage.jsx';
import SellerDashboard from '../features/seller/SellerDashboard.jsx';
import AdminShopsPage from '../features/admin/AdminShopsPage.jsx';
import AdminShopDetailPage from '../features/admin/AdminShopDetailPage.jsx';
import ShopPage from '../features/shops/ShopPage.jsx';
import ProductsPage from '../features/products/ProductsPage.jsx';
import ProductPage from '../features/products/ProductPage.jsx';
import SellerProductsPage from '../features/seller/SellerProductsPage.jsx';
import SellerOrdersPage from '../features/seller/SellerOrdersPage.jsx';
import ProductEditorPage from '../features/seller/ProductEditorPage.jsx';
import AdminProductsPage from '../features/admin/AdminProductsPage.jsx';
import AdminProductDetailPage from '../features/admin/AdminProductDetailPage.jsx';
import AdminCategoriesPage from '../features/admin/AdminCategoriesPage.jsx';
import CartPage from '../features/cart/CartPage.jsx';
import CheckoutPage from '../features/cart/CheckoutPage.jsx';
import CheckoutStatusPage from '../features/cart/CheckoutStatusPage.jsx';
import OrdersPage from '../features/buyer/OrdersPage.jsx';
import AdminOrdersPage from '../features/admin/AdminOrdersPage.jsx';
import AdminPayoutsPage from '../features/admin/AdminPayoutsPage.jsx';
import AdminDisputesPage from '../features/admin/AdminDisputesPage.jsx';
import DisputePage from '../features/disputes/DisputePage.jsx';
import AdminUsersPage from '../features/admin/AdminUsersPage.jsx';
import AdminUserDetailPage from '../features/admin/AdminUserDetailPage.jsx';
import AdminActivityPage from '../features/admin/AdminActivityPage.jsx';
import AdminPayoutRunPage from '../features/admin/AdminPayoutRunPage.jsx';
import SellerPayoutsPage from '../features/seller/SellerPayoutsPage.jsx';
import SellerReviewsPage from '../features/seller/SellerReviewsPage.jsx';
import AdminReviewsPage from '../features/admin/AdminReviewsPage.jsx';
import AdminReportsPage from '../features/admin/AdminReportsPage.jsx';
import AdminBlogPage from '../features/admin/AdminBlogPage.jsx';
// Admin only, so its code (charts, icons) loads when an admin opens it.
const AdminDashboardPage = lazy(() => import('../features/admin/dashboard/AdminDashboardPage.jsx'));
import AdminPostEditorPage from '../features/admin/AdminPostEditorPage.jsx';
import InfoPage from '../features/info/InfoPage.jsx';
import { INFO_PAGES } from '../features/info/pages.js';
import RequireAuth from './RequireAuth.jsx';
import { ADMIN_LINKS, BUYER_LINKS, SELLER_LINKS } from './areas.js';

// Shells inside an area sit in the area's own container.

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />

        {/* Public */}
        <Route path="products" element={<ProductsPage />} />
        <Route path="products/:id/:slug?" element={<ProductPage />} />
        <Route path="shops/:slug" element={<ShopPage />} />
        <Route path="cart" element={<CartPage />} />
        {INFO_PAGES.map((p) => (
          <Route key={p.path} path={p.path} element={<InfoPage title={p.title} source={p.source} />} />
        ))}
        <Route element={<RequireAuth />}>
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="checkout/:checkoutId" element={<CheckoutStatusPage />} />
          <Route path="disputes/:id" element={<DisputePage />} />
          <Route path="orders/:orderId/dispute" element={<DisputePage />} />
        </Route>
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} />

        {/* Buyer area: any signed-in user */}
        <Route element={<RequireAuth />}>
          <Route path="account" element={<AreaLayout title="My account" links={BUYER_LINKS} />}>
            <Route index element={<AccountOverview />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>
        </Route>

        {/* Seller area: the dashboard is where any signed-in user applies to sell
            (step 3); the rest needs an approved shop. */}
        <Route element={<RequireAuth />}>
          <Route path="seller" element={<AreaLayout title="Seller" links={SELLER_LINKS} />}>
            <Route index element={<SellerDashboard />} />
            <Route element={<RequireAuth roles={['seller']} />}>
              <Route path="products" element={<SellerProductsPage />} />
              <Route path="products/new" element={<ProductEditorPage />} />
              <Route path="products/:id" element={<ProductEditorPage />} />
              <Route path="orders" element={<SellerOrdersPage />} />
              <Route path="payouts" element={<SellerPayoutsPage />} />
              <Route path="reviews" element={<SellerReviewsPage />} />
            </Route>
          </Route>
        </Route>

        {/* Admin area */}
        <Route element={<RequireAuth roles={['admin']} />}>
          <Route path="admin" element={<AreaLayout title="Admin" links={ADMIN_LINKS} />}>
            <Route
              index
              element={
                <Suspense fallback={<p role="status">Loading the dashboard…</p>}>
                  <AdminDashboardPage />
                </Suspense>
              }
            />
            <Route path="shops" element={<AdminShopsPage />} />
            <Route path="shops/:id" element={<AdminShopDetailPage />} />
            <Route path="products" element={<AdminProductsPage />} />
            <Route path="products/:id" element={<AdminProductDetailPage />} />
            <Route path="categories" element={<AdminCategoriesPage />} />
            <Route path="orders" element={<AdminOrdersPage />} />
            <Route path="payouts" element={<AdminPayoutsPage />} />
            <Route path="payouts/runs/:id" element={<AdminPayoutRunPage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="users/:id" element={<AdminUserDetailPage />} />
            <Route path="activity" element={<AdminActivityPage />} />
            <Route path="disputes" element={<AdminDisputesPage />} />
            <Route path="reviews" element={<AdminReviewsPage />} />
            <Route path="reports" element={<AdminReportsPage />} />
            <Route path="blog" element={<AdminBlogPage />} />
            <Route path="blog/new" element={<AdminPostEditorPage />} />
            <Route path="blog/:id" element={<AdminPostEditorPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
