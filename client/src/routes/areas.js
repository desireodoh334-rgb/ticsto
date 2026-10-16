// Side-nav links for each signed-in area. `roles` hides a link from other roles
// (the routes in AppRoutes.jsx enforce the same rule).
export const BUYER_LINKS = [
  { to: '/account', label: 'Overview', end: true },
  { to: '/account/orders', label: 'Orders' },
  { to: '/account/profile', label: 'Profile' },
];

export const SELLER_LINKS = [
  { to: '/seller', label: 'Dashboard', end: true },
  { to: '/seller/shop', label: 'Shop', roles: ['seller'] },
  { to: '/seller/products', label: 'Products', roles: ['seller'] },
  { to: '/seller/orders', label: 'Orders', roles: ['seller'] },
  { to: '/seller/payouts', label: 'Payouts', roles: ['seller'] },
];

export const ADMIN_LINKS = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/shops', label: 'Shop approvals' },
  { to: '/admin/products', label: 'Product approvals' },
  { to: '/admin/orders', label: 'Orders' },
  { to: '/admin/payouts', label: 'Payouts' },
  { to: '/admin/disputes', label: 'Disputes' },
  { to: '/admin/reports', label: 'Listing reports' },
];
