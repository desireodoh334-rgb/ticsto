import { useState } from 'react';
import { useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import BankSelect, { useBanks } from '../../components/form/BankSelect.jsx';
import Field from '../../components/form/Field.jsx';
import { api } from '../../api/client.js';
import { countryName } from '../../utils/countries.js';
import { clearReferralCode, getReferralCode, isReferralCode, normalizeReferralCode } from '../../utils/referralCode.js';
import { useForm } from '../auth/useForm.js';
import styles from './Seller.module.css';

const ID_TYPES = 'image/jpeg,image/png,image/webp';
const REG_TYPES = 'image/jpeg,image/png,image/webp,application/pdf';

// Seller application. `shop` is the previous (rejected) application when
// resubmitting; its details prefill the form and its files can be kept.
export default function ApplicationForm({ meta, shop, onSubmitted }) {
  const app = shop?.application;
  const [params] = useSearchParams();
  const banks = useBanks();
  const { bind, values, submit, submitting, formError } = useForm({
    shopName: shop?.name ?? '',
    description: shop?.description ?? '',
    legalName: app?.legalName ?? '',
    phone: app?.phone ?? '',
    addressLine1: app?.address?.line1 ?? '',
    addressLine2: app?.address?.line2 ?? '',
    city: app?.address?.city ?? '',
    region: app?.address?.region ?? '',
    postalCode: app?.address?.postalCode ?? '',
    country: shop?.country ?? (meta.sellerCountries.length === 1 ? meta.sellerCountries[0].code : ''),
    bankCode: shop?.payout?.bankCode ?? '',
    payoutProvider: shop?.payout?.bankCode ? '' : (shop?.payout?.provider ?? ''),
    payoutAccountName: shop?.payout?.accountName ?? '',
    payoutAccountNumber: '',
    // From a shared link (/seller?ref=TIC-…), or saved from one in the last
    // 30 days; only on the first application.
    referralCode: shop ? '' : isReferralCode(params.get('ref')) ? normalizeReferralCode(params.get('ref')) : getReferralCode(),
  });
  const [files, setFiles] = useState({});
  const [fileErrors, setFileErrors] = useState({});
  const hasDoc = (kind) => app?.documents?.some((d) => d.kind === kind);

  const pickFile = (name) => (e) => {
    setFiles((f) => ({ ...f, [name]: e.target.files[0] }));
    setFileErrors(({ [name]: _cleared, ...rest }) => rest);
  };

  async function onSubmit(e) {
    e.preventDefault();
    setFileErrors({});
    const result = await submit(async (vals) => {
      const body = new FormData();
      for (const [k, v] of Object.entries(vals)) body.append(k, v);
      for (const [k, file] of Object.entries(files)) if (file) body.append(k, file);
      try {
        return await api('/shops/application', { method: 'POST', body });
      } catch (err) {
        setFileErrors({ governmentId: err.fields?.governmentId, businessRegistration: err.fields?.businessRegistration });
        throw err;
      }
    });
    if (result) {
      clearReferralCode();
      onSubmitted(result.shop);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className={styles.form}>
      {formError && <Alert variant="error" title={formError} />}

      <fieldset className={styles.fieldset}>
        <legend>Your business</legend>
        <Field label="Business name" hint="Shown to buyers as your shop name." required maxLength={80} {...bind('shopName')} />
        <Field label="Description (optional)" as="textarea" rows={4} maxLength={2000} hint="What you sell, in a sentence or two." {...bind('description')} />
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>About you</legend>
        <Field label="Full name" hint="Exactly as it appears on your government ID." autoComplete="name" required {...bind('legalName')} />
        <Field label="Phone" type="tel" autoComplete="tel" hint="Nigerian number: +234 or 0 followed by 10 digits, e.g. 0803 123 4567." required {...bind('phone')} />
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Business address</legend>
        <Field label="Street address" autoComplete="address-line1" required {...bind('addressLine1')} />
        <Field label="Address line 2 (optional)" autoComplete="address-line2" {...bind('addressLine2')} />
        <div className={styles.row}>
          <Field label="City" autoComplete="address-level2" required {...bind('city')} />
          <Field label="State or region" autoComplete="address-level1" required {...bind('region')} />
        </div>
        <div className={styles.row}>
          <Field label="Postal code (optional)" autoComplete="postal-code" {...bind('postalCode')} />
          <Field label="Country" as="select" required {...bind('country')}>
            {meta.sellerCountries.length > 1 && <option value="">Choose your country</option>}
            {meta.sellerCountries.map((c) => (
              <option key={c.code} value={c.code}>
                {countryName(c.code)}
              </option>
            ))}
          </Field>
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Payout account</legend>
        <p className={styles.note}>
          Where TICSTO sends your earnings. We store the account number encrypted and only show its last 4 digits.
        </p>
        <p className={styles.note}>Bank accounts only. OPay, PalmPay and other mobile-money banks are in the list.</p>
        {banks.banks && <BankSelect banks={banks.banks} value={values.bankCode} error={bind('bankCode').error} onChange={(code) => bind('bankCode').onChange({ target: { value: code } })} />}
        {banks.loading && <p role="status">Loading banks…</p>}
        {banks.failed && (
          <Field
            label="Bank name"
            hint="We couldn’t load the list of banks. Type your bank’s name; you’ll pick it from the list before your first payout."
            required
            {...bind('payoutProvider')}
            error={bind('payoutProvider').error ?? bind('bankCode').error}
          />
        )}
        <Field label="Account name" hint="The name the account is registered under." required {...bind('payoutAccountName')} />
        <Field
          label="Account number"
          inputMode="numeric"
          autoComplete="off"
          hint={
            shop?.payout?.accountLast4
              ? `Please enter it again. We have the one ending ${shop.payout.accountLast4}.`
              : values.country === 'NG'
                ? '10 digits (NUBAN). For OPay or PalmPay, usually your phone number without the first 0.'
                : 'Digits only.'
          }
          required
          {...bind('payoutAccountNumber')}
        />
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Verification documents</legend>
        <p className={styles.note}>
          Your documents are stored encrypted and are only seen by the TICSTO review team. They are never shown on your shop page.
        </p>
        <Field
          label={hasDoc('government_id') ? 'Government ID photo (optional: replace the one you sent)' : 'Government ID photo'}
          type="file"
          accept={ID_TYPES}
          hint="A clear photo of your passport, national ID card or driver’s licence. JPEG, PNG or WebP, up to 5 MB."
          required={!hasDoc('government_id')}
          error={fileErrors.governmentId}
          onChange={pickFile('governmentId')}
        />
        <Field
          label={hasDoc('business_registration') ? 'Business registration (optional: replace the one you sent)' : 'Business registration (optional)'}
          type="file"
          accept={REG_TYPES}
          hint="Only if your business is registered, e.g. a CAC certificate. JPEG, PNG, WebP or PDF, up to 5 MB."
          error={fileErrors.businessRegistration}
          onChange={pickFile('businessRegistration')}
        />
      </fieldset>

      {!shop && (
        <fieldset className={styles.fieldset}>
          <legend>Referral (optional)</legend>
          <Field
            label="Referral code"
            hint="If another TICSTO seller gave you a code, enter it here. It can’t be added or changed after you apply."
            autoComplete="off"
            maxLength={20}
            placeholder="TIC-XXXXXX"
            {...bind('referralCode')}
          />
        </fieldset>
      )}

      <button type="submit" className="btn btn-primary" disabled={submitting}>
        {submitting ? 'Sending…' : shop ? 'Resubmit application' : 'Submit application'}
      </button>
    </form>
  );
}
