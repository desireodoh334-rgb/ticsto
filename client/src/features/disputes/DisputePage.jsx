import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import Container from '../../components/layout/Container.jsx';
import { api, apiBlob, errorText } from '../../api/client.js';
import { formatDate, formatDateTime, formatMoney, majorToMinor } from '../../utils/money.js';
import { plural } from '../../utils/plural.js';
import styles from './Disputes.module.css';
import { newRequestId } from '../../utils/requestId.js';

const REASONS = { not_received: 'It hasn’t arrived', not_as_described: 'It isn’t what was described', damaged: 'It arrived damaged', other: 'Something else' };
const WHO = { buyer: 'Buyer', seller: 'Seller', admin: 'TICSTO' };
const OUTCOMES = {
  release_to_seller: 'Payment released to the seller',
  refund_full: 'Full refund to the buyer',
  refund_partial: 'Partial refund to the buyer',
};
const MAX_FILES = 5;

// One evidence file, loaded with the signed-in session (there's no public link).
function EvidenceItem({ disputeId, item }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl;
    let cancelled = false;
    apiBlob(`/disputes/${disputeId}/evidence/${item.id}`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [disputeId, item.id]);
  return (
    <li>
      {failed && <p className={styles.muted}>Couldn’t load this file.</p>}
      {!url && !failed && <p role="status">Loading…</p>}
      {url && item.mimeType.startsWith('image/') && (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={item.caption || `Photo from the ${WHO[item.role]?.toLowerCase() ?? 'party'}`} />
        </a>
      )}
      {url && item.mimeType === 'application/pdf' && (
        <a href={url} target="_blank" rel="noreferrer" className="btn btn-secondary">
          Open PDF
        </a>
      )}
      <p className={styles.muted}>
        {WHO[item.role]} · {formatDate(item.at)}
        {item.caption ? ` · ${item.caption}` : ''}
      </p>
    </li>
  );
}

function MessageForm({ disputeId, onSent }) {
  const [body, setBody] = useState('');
  const [state, setState] = useState({});
  async function send(e) {
    e.preventDefault();
    setState({ busy: true });
    try {
      const d = await api(`/disputes/${disputeId}/messages`, { method: 'POST', body: { body } });
      setBody('');
      setState({});
      onSent(d.dispute);
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }
  return (
    <form onSubmit={send} noValidate>
      {state.error && !state.fields?.body && <Alert variant="error" title={state.error} />}
      <Field label="Add a message" as="textarea" rows={3} maxLength={2000} value={body} error={state.fields?.body} onChange={(e) => setBody(e.target.value)} />
      <button type="submit" className="btn btn-primary" disabled={state.busy}>
        {state.busy ? 'Sending…' : 'Send message'}
      </button>
    </form>
  );
}

function EvidenceForm({ disputeId, left, onSent }) {
  const [files, setFiles] = useState([]);
  const [caption, setCaption] = useState('');
  const [state, setState] = useState({});
  async function upload(e) {
    e.preventDefault();
    const body = new FormData();
    for (const f of files) body.append('files', f);
    if (caption) body.append('caption', caption);
    setState({ busy: true });
    try {
      const d = await api(`/disputes/${disputeId}/evidence`, { method: 'POST', body });
      setFiles([]);
      setCaption('');
      setState({});
      e.target.reset();
      onSent(d.dispute);
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }
  if (left <= 0) return <p className={styles.muted}>You’ve added the most files allowed ({MAX_FILES}).</p>;
  return (
    <form onSubmit={upload} noValidate>
      {state.error && !state.fields?.files && <Alert variant="error" title={state.error} />}
      <Field
        label="Add photos or PDFs"
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,application/pdf"
        hint={`Up to ${plural(left, 'more file')}, 5 MB each. Only you, the other party and TICSTO can see them.`}
        error={state.fields?.files}
        onChange={(e) => setFiles([...e.target.files])}
      />
      <Field label="What do they show? (optional)" maxLength={200} value={caption} onChange={(e) => setCaption(e.target.value)} />
      <button type="submit" className="btn btn-secondary" disabled={state.busy || !files.length}>
        {state.busy ? 'Uploading…' : 'Upload'}
      </button>
    </form>
  );
}

// The admin's decision (decision 9.3): release, full refund, or partial refund.
function DecisionForm({ dispute, onDecided }) {
  const [outcome, setOutcome] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [state, setState] = useState({});
  const [requestId] = useState(newRequestId);
  const c = dispute.order?.charge;
  async function submit(e) {
    e.preventDefault();
    const refundMinor = outcome === 'refund_partial' ? majorToMinor(amount) : undefined;
    if (outcome === 'refund_partial' && refundMinor == null) return setState({ fields: { refundMinor: 'Enter an amount in naira, e.g. 5000 or 5,000.50.' } });
    setState({ busy: true });
    try {
      const d = await api(`/admin/disputes/${dispute.id}/decide`, { method: 'POST', body: { outcome, reason, requestId, ...(refundMinor != null && { refundMinor }) } });
      setState({});
      onDecided(d.dispute);
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }
  return (
    <form onSubmit={submit} noValidate className={styles.box}>
      <h2>Decision</h2>
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}
      <fieldset className={styles.choices}>
        <legend>What happens to the payment ({c ? formatMoney(c.totalMinor, c.currency) : '—'})?</legend>
        {Object.entries(OUTCOMES).map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="outcome" value={value} checked={outcome === value} onChange={() => setOutcome(value)} />
            {label}
          </label>
        ))}
        {state.fields?.outcome && <p className={styles.muted}>{state.fields.outcome}</p>}
      </fieldset>
      {outcome === 'refund_partial' && (
        <Field
          label="Refund amount (₦)"
          inputMode="decimal"
          hint="Comes out of the items first, then shipping. TICSTO’s commission is only on the items the seller keeps."
          value={amount}
          error={state.fields?.refundMinor}
          onChange={(e) => setAmount(e.target.value)}
        />
      )}
      <Field label="Reason (required)" as="textarea" rows={3} hint="Admins only. Explain the decision for the record." value={reason} error={state.fields?.reason} onChange={(e) => setReason(e.target.value)} />
      <p className={styles.muted}>Refunds are then sent by hand in the Flutterwave dashboard and marked as sent under Admin › Disputes.</p>
      <button type="submit" className="btn btn-primary" disabled={state.busy || !outcome}>
        {state.busy ? 'Saving…' : 'Record decision'}
      </button>
    </form>
  );
}

export default function DisputePage() {
  const { id, orderId } = useParams();
  const [state, setState] = useState({ loading: true });
  const path = id ? `/disputes/${id}` : `/disputes/by-order/${orderId}`;
  const load = useCallback(() => {
    api(path)
      .then((d) => setState({ dispute: d.dispute }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [path]);
  useEffect(load, [load]);
  const update = (dispute) => setState({ dispute });

  if (state.loading) return <Container><p role="status">Loading…</p></Container>;
  if (state.error) return <Container><Alert variant="error" title={state.error} /></Container>;
  const d = state.dispute;
  const o = d.order;
  const mineCount = (d.evidence ?? []).filter((e) => e.mine).length;
  const back = d.yourRole === 'admin' ? '/admin/disputes' : d.yourRole === 'seller' ? '/seller/orders?status=disputed' : o?.checkoutId ? `/checkout/${o.checkoutId}` : '/account/orders';

  return (
    <Container>
      <div className={styles.page}>
        <title>{`Problem with order ${o?.orderNumber ?? ''} · TICSTO`}</title>
        <p>
          <Link to={back}>← Back</Link>
        </p>
        <h1>Problem with order {o?.orderNumber}</h1>
        <p>
          <strong>{REASONS[d.reason] ?? d.reason}</strong> · reported {formatDate(d.createdAt)} · from {o?.shop?.name ?? 'the shop'}
        </p>
        <p className={styles.body}>{d.description}</p>
        {o && (
          <p className={styles.muted}>
            {o.items.map((i) => `${i.title} × ${i.qty}`).join(', ')}
            {o.charge && ` · ${formatMoney(o.charge.totalMinor, o.charge.currency)}`}
            {o.trackingNote && ` · Tracking: ${o.trackingNote}`}
          </p>
        )}

        {d.resolution ? (
          <Alert variant={d.resolution.outcome === 'release_to_seller' ? 'warning' : 'success'} title={`Decided: ${OUTCOMES[d.resolution.outcome]}`}>
            {d.resolution.outcome !== 'release_to_seller' && <p>Refund: {formatMoney(d.resolution.refundMinor, d.resolution.currency)}.</p>}
            {d.refunds?.map((r) => (
              <p key={r.id}>{r.status === 'sent' ? `Refund sent on ${formatDate(r.sentAt)}.` : 'TICSTO is sending the refund to the buyer’s original payment method.'}</p>
            ))}
            {d.yourRole === 'admin' && d.resolution.reason && <p>Reason (admins only): {d.resolution.reason}</p>}
          </Alert>
        ) : (
          <Alert variant="warning" title="The payment is on hold until TICSTO decides.">
            <p>
              {d.sellerRespondedAt
                ? `The seller responded on ${formatDate(d.sellerRespondedAt)}.`
                : `The seller is asked to respond by ${formatDateTime(d.sellerRespondBy)}.`}{' '}
              TICSTO can decide at any time.
            </p>
          </Alert>
        )}

        <h2>Messages</h2>
        {d.messages.length === 0 ? (
          <p className={styles.muted}>No messages yet.</p>
        ) : (
          <ul className={styles.thread}>
            {d.messages.map((m) => (
              <li key={m.id} className={`${styles.message} ${m.mine ? styles.mine : ''}`}>
                <span className={styles.who}>
                  {m.mine ? 'You' : WHO[m.role]} <span className={styles.muted}>· {formatDateTime(m.at)}</span>
                </span>
                <p className={styles.body}>{m.body}</p>
              </li>
            ))}
          </ul>
        )}
        {d.isOpen && <MessageForm disputeId={d.id} onSent={update} />}

        <h2>Evidence</h2>
        {d.evidence.length === 0 ? (
          <p className={styles.muted}>No files yet.</p>
        ) : (
          <ul className={styles.evidence}>
            {d.evidence.map((item) => (
              <EvidenceItem key={item.id} disputeId={d.id} item={item} />
            ))}
          </ul>
        )}
        {d.isOpen && <EvidenceForm disputeId={d.id} left={MAX_FILES - mineCount} onSent={update} />}

        {d.yourRole === 'admin' && d.isOpen && <DecisionForm dispute={d} onDecided={update} />}
      </div>
    </Container>
  );
}
