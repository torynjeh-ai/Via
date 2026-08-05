import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { forgotPassword } from '../api/auth';
import PhoneInput from '../components/PhoneInput';
import ViaLogo from '../components/ViaLogo';
import styles from './Auth.module.css';

export default function ForgotPassword() {
  const [phone, setPhone]     = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await forgotPassword({ phone });
      // Navigate to reset page regardless — prevents phone enumeration
      navigate('/reset-password', {
        state: {
          phone,
          fallback_code: res.data?.fallback_code || null,
        },
      });
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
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
        <h1 className={styles.title}>Forgot Password</h1>
        <p className={styles.subtitle}>
          Enter your phone number and we'll send a verification code to reset your password.
        </p>

        {error && <div className={styles.error}>{error}</div>}

        <form onSubmit={handleSubmit}>
          <PhoneInput label="Phone Number" value={phone} onChange={setPhone} required />
          <button className={styles.btn} disabled={loading || !phone}>
            {loading ? 'Sending code…' : 'Send Verification Code'}
          </button>
        </form>

        <p className={styles.switch}>
          Remember your password? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
