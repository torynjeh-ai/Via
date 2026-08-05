import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { resetPassword } from '../api/auth';
import { useAuth } from '../context/AuthContext';
import ViaLogo from '../components/ViaLogo';
import styles from './Auth.module.css';

export default function ResetPassword() {
  const { state }     = useLocation();
  const phone         = state?.phone || '';
  const fallbackCode  = state?.fallback_code || null;

  const [code, setCode]               = useState(fallbackCode || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm]         = useState('');
  const [loading, setLoading]         = useState(false);
  const [error, setError]             = useState('');
  const [showPass, setShowPass]       = useState(false);

  const { signIn } = useAuth();
  const navigate   = useNavigate();

  // Redirect if arrived without phone state
  if (!phone) {
    navigate('/forgot-password');
    return null;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (code.length !== 6) { setError('Enter the 6-digit verification code.'); return; }
    if (newPassword.length < 6) { setError('Password must be at least 6 characters.'); return; }
    if (newPassword !== confirm) { setError('Passwords do not match.'); return; }

    setLoading(true);
    try {
      const res = await resetPassword({ phone, code, new_password: newPassword });
      signIn(res.data.token, res.data.user);
      navigate('/');
    } catch (err) {
      setError(err.message || 'Could not reset password. Please check your code and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.card}>
        <div className={styles.cardTop}>
          <div className={styles.logo}><ViaLogo size={60} /></div>
        </div>
        <h1 className={styles.title}>Reset Password</h1>
        <p className={styles.subtitle}>
          Enter the code sent to <strong>{phone}</strong> and choose a new password.
        </p>

        {/* Fallback code banner — only shown when SMS fails (dev/testing) */}
        {fallbackCode && (
          <div style={{
            background: '#fef9c3', border: '1.5px solid #fcd34d', borderRadius: 10,
            padding: '12px 16px', marginBottom: 16, textAlign: 'center',
          }}>
            <div style={{ fontSize: 13, color: '#92400e', marginBottom: 4 }}>
              📱 SMS unavailable — use this code:
            </div>
            <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: 6, color: '#1a1a2e' }}>
              {fallbackCode}
            </div>
          </div>
        )}

        {error && <div className={styles.error}>{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className={styles.field}>
            <label>Verification Code</label>
            <input
              type="text"
              inputMode="numeric"
              placeholder="123456"
              value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              maxLength={6}
              autoComplete="one-time-code"
              required
            />
          </div>

          <div className={styles.field}>
            <label>New Password</label>
            <div style={{ position: 'relative' }}>
              <input
                type={showPass ? 'text' : 'password'}
                placeholder="At least 6 characters"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
                style={{ paddingRight: 44 }}
              />
              <button
                type="button"
                onClick={() => setShowPass(v => !v)}
                style={{
                  position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--text-sub)', fontSize: 14, padding: 4,
                }}
              >
                {showPass ? '🙈' : '👁️'}
              </button>
            </div>
          </div>

          <div className={styles.field}>
            <label>Confirm Password</label>
            <input
              type={showPass ? 'text' : 'password'}
              placeholder="Repeat your new password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              autoComplete="new-password"
              required
            />
          </div>

          {/* Strength hint */}
          {newPassword && (
            <p style={{ fontSize: 12, color: newPassword.length >= 8 ? 'var(--success)' : 'var(--text-muted)', marginTop: -8, marginBottom: 12 }}>
              {newPassword.length < 6 ? '⚠️ Too short' : newPassword.length < 8 ? '👍 OK' : '✅ Strong'}
            </p>
          )}

          <button className={styles.btn} disabled={loading}>
            {loading ? 'Updating password…' : 'Reset Password'}
          </button>
        </form>

        <p className={styles.switch}>
          <Link to="/forgot-password">← Resend code</Link>
          {' · '}
          <Link to="/login">Back to login</Link>
        </p>
      </div>
    </div>
  );
}
