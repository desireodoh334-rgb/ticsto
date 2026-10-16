import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

// The cart lives in this browser only: [{ productId, qty }]. Prices are never
// stored here; the server prices the cart every time it's shown.
const STORAGE_KEY = 'ticsto_cart';
const MAX_QTY = 99;
const CartContext = createContext(null);

function load() {
  try {
    const items = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(items) ? items.filter((i) => typeof i?.productId === 'string' && Number.isInteger(i.qty) && i.qty > 0) : [];
  } catch {
    return []; // storage blocked or corrupt: start with an empty cart
  }
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // private mode or storage full: the cart still works for this visit
    }
  }, [items]);

  // Keep tabs in sync.
  useEffect(() => {
    const onStorage = (e) => e.key === STORAGE_KEY && setItems(load());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const add = useCallback((productId, qty = 1) => {
    setItems((current) => {
      const existing = current.find((i) => i.productId === productId);
      if (existing) return current.map((i) => (i.productId === productId ? { ...i, qty: Math.min(MAX_QTY, i.qty + qty) } : i));
      return [...current, { productId, qty: Math.min(MAX_QTY, qty) }];
    });
  }, []);

  const setQty = useCallback((productId, qty) => {
    setItems((current) => current.map((i) => (i.productId === productId ? { ...i, qty: Math.max(1, Math.min(MAX_QTY, qty)) } : i)));
  }, []);

  const remove = useCallback((productId) => setItems((current) => current.filter((i) => i.productId !== productId)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(
    () => ({ items, count: items.reduce((n, i) => n + i.qty, 0), add, setQty, remove, clear }),
    [items, add, setQty, remove, clear]
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside <CartProvider>');
  return ctx;
}
