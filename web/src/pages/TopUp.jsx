import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { topUp, getPaymentStatus } from '../api/wallet';
import { useAuth } from '../context/AuthContext';
import PhoneInput from '../components/PhoneInput';
import styles from './TopUp.module.css';

const PAYMENT_METHODS = [
  { value: 'mtn_momo',     label: '📱 MTN Mobile Money', available: true },
  { value: 'orange_money', label: '🟠 Orange Money',      available: true },
  { value: 'card',         label: '💳 Card',              available: false },
];

export default function TopUp() {
  const { user } = useAuth();
  const [xafAmount, setXafAmount]           = useState('');
  const [paymentMethod, setPaymentMethod]   = useState('mtn_momo');
  const [phone, setPhone]                   = useState(user?.phone || '');
  const [loading, setLoading]               = useState(false);
  const [success, setSuccess]               = useState(null);
  const [error, setError]                   = useState('');
  const [pendingTransId, setPendingTransId] = useState(null);
  const [pollStatus, setPollStatus]         = useState('');
  const pollRef = useRef(null);

  // Poll MeSomb for payment confirmation
  useEffect(() => {
    if (!pendingTransId) return;
    let attempts = 0;
    const MAX = 36; // 3 minutes at 5s intervals

    pollRef.current = setInterval(async () => {
      attempts++;
      try {
        const res = await getPaymentStatus(pendingTransId);
        const { status, new_balance, tc_amount, xaf_amount } = res.data;

        if (status === 'SUCCESSFUL') {
          clearInterval(pollRef.current);
          setPendingTransId(null);
          setPollStatus('');
          setSuccess({ tc_amount, xaf_amount, new_balance });
          setXafAmount('');
          setLoading(false);
        } else if (status === 'FAILED' || status === 'EXPIRED') {
          clearInterval(pollRef.current);
          setPendingTransId(null);
          setPollStatus('');
          setError(status === 'FAILED' ? 'Payment was declined. Please try again.' : 'Payment timed out. Please try again.');
          setLoading(false);
        } else {
          setPollStatus('Waiting for your approval…');
        }
      } catch { /* ignore poll errors */ }

      if (attempts >= MAX) {
        clearInterval(pollRef.current);
        setPendingTransId(null);
        setPollStatus('');
        setError('No response from your phone. If you approved the payment, your wallet will be credited shortly.');
        setLoading(false);
      }
    }, 5000);

    return () => clearInterval(pollRef.current);
  }, [pendingTransId]);

  const tcPreview = xafAmount && Number(xafAmount) >= 100
    ? (Number(xafAmount) / 10000).toFixed(4)
    : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess(null);
    const amount = Number(xafAmount);
    if (!amount || amount < 100) { setError('Minimum deposit amount is 100 XAF'); return; }
    if (!phone) { setError('Please enter your MoMo phone number'); return; }

    setLoading(true);
    try {
      const res = await topUp({ xaf_amount: amount, payment_method: paymentMethod, phone });
      const { transId, status, tc_amount, new_balance } = res.data;

      // Immediate success (some MeSomb accounts)
      if (status === 'SUCCESSFUL') {
        setSuccess({ tc_amount, xaf_amount: amount, new_balance });
        setXafAmount('');
        setLoading(false);
        return;
      }

      // Pending — poll for confirmation
      setPendingTransId(transId);
      setPollStatus('Waiting for your approval…');
    } catch (err) {
      setError(err.message || 'Failed to initiate payment. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Link to="/wallet" className={styles.back}>← Back to Wallet</Link>
        <h1 className={styles.title}>Deposit to Wallet</h1>
        <p className={styles.subtitle}>Pay via MTN MoMo or Orange Money</p>
      </div>

      {success && (
        <div className={styles.successBanner}>
          <span>✅</span>
          <div>
            <strong>Deposit successful!</strong>
            <p>Credited <strong>{Number(success.tc_amount).toFixed(4)} TC</strong>. New balance: <strong>{Number(success.new_balance).toFixed(4)} TC</strong></p>
          </div>
        </div>
      )}

      {error && <div className={styles.errorBanner}><span>⚠️</span><p>{error}</p></div>}

      {/* Pending approval banner */}
      {pendingTransId && (
        <div className={styles.pendingBanner}>
          <div className={styles.spinner} />
          <div>
            <strong>Check your phone</strong>
            <p>A payment prompt has been sent to <strong>{phone}</strong>. Open your MoMo app and approve the payment.</p>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>This page updates automatically once confirmed.</p>
          </div>
        </div>
      )}

      {!success && (
        <form className={styles.form} onSubmit={handleSubmit}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="xafAmount">Amount (XAF)</label>
            <input id="xafAmount" type="number" className={styles.input}
              value={xafAmount} onChange={e => setXafAmount(e.target.value)}
              placeholder="e.g. 10000" min="100" step="100" required disabled={loading} />
            {tcPreview && <p className={styles.preview}>≈ {tcPreview} TC will be credited</p>}
          </div>

          <div className={styles.field}>
            <label className={styles.label}>Payment Method</label>
            <div className={styles.methodGrid}>
              {PAYMENT_METHODS.map(m => (
                <button key={m.value} type="button"
                  className={`${styles.methodBtn} ${paymentMethod === m.value ? styles.methodActive : ''} ${!m.available ? styles.methodDisabled : ''}`}
                  onClick={() => { if (!m.available) return; setPaymentMethod(m.value); }}
                  disabled={loading}
                  title={!m.available ? 'Card payments are not available at the moment' : undefined}
                >
                  {m.label}
                  {!m.available && <span style={{ display: 'block', fontSize: 10, color: '#9ca3af', marginTop: 2 }}>Not available</span>}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label}>MoMo Phone Number</label>
            <p className={styles.hint}>The payment prompt will be sent to this number.</p>
            <PhoneInput value={phone} onChange={setPhone} required />
          </div>

          <button type="submit" className={styles.submitBtn} disabled={loading || !!pendingTransId}>
            {pendingTransId
              ? (pollStatus || 'Waiting for approval…')
              : loading
                ? 'Sending prompt…'
                : `Deposit${xafAmount ? ` ${Number(xafAmount).toLocaleString()} XAF` : ''}`}
          </button>
        </form>
      )}
    </div>
  );
}
