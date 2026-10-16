import { useState } from 'react';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api } from '../../api/client.js';
import { centsToInput, formatUsd } from '../../utils/money.js';
import { useForm } from '../auth/useForm.js';
import styles from './Seller.module.css';

// One flat shipping fee per order from this shop. Buyers can't check out
// from the shop until it's set.
export default function ShippingForm({ shop, onSaved }) {
  const [saved, setSaved] = useState(false);
  const { bind, submit, submitting, formError } = useForm({ shippingFee: centsToInput(shop.shippingFeeUsdCents) });
  const notSet = shop.shippingFeeUsdCents == null;

  async function onSubmit(e) {
    e.preventDefault();
    setSaved(false);
    const result = await submit((v) => api('/shops/mine/shipping', { method: 'PATCH', body: v }));
    if (result) {
      setSaved(true);
      onSaved(result.shop);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className={styles.shippingForm}>
      {notSet && <Alert variant="warning" title="Set your shipping fee so buyers can order from you." />}
      {formError && <Alert variant="error" title={formError} />}
      {saved && <Alert variant="success" title={`Shipping fee saved: ${shop.shippingFeeUsdCents === 0 ? 'free shipping' : formatUsd(shop.shippingFeeUsdCents)} per order.`} />}
      <Field
        label="Shipping fee per order (US$)"
        inputMode="decimal"
        hint="Charged once per order from your shop, however many items. Enter 0 for free shipping."
        required
        {...bind('shippingFee')}
      />
      <button type="submit" className="btn btn-secondary" disabled={submitting}>
        {submitting ? 'Saving…' : 'Save shipping fee'}
      </button>
    </form>
  );
}
