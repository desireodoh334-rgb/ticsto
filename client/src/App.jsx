import { useEffect } from 'react';
import { BrowserRouter, useLocation } from 'react-router';
import { AuthProvider } from './context/AuthContext.jsx';
import { CartProvider } from './context/CartContext.jsx';
import AppRoutes from './routes/AppRoutes.jsx';
import { captureReferralCode } from './utils/referralCode.js';

// Keeps a referral code from any link (?ref=TIC-…), so it survives signing up
// or in before the seller application.
function ReferralCapture() {
  const { search } = useLocation();
  useEffect(() => {
    captureReferralCode(search);
  }, [search]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <ReferralCapture />
      <AuthProvider>
        <CartProvider>
          <AppRoutes />
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
