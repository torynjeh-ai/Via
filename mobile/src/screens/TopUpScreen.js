import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Linking,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { topUp, getPaymentStatus } from '../api/wallet';
import { colors, spacing, fontSize } from '../theme';

const PAYMENT_METHODS = [
  { value: 'mtn_momo',     label: '📱 MTN Mobile Money', available: true },
  { value: 'orange_money', label: '🟠 Orange Money',      available: true },
  { value: 'card',         label: '💳 Card',              available: false },
];

export default function TopUpScreen() {
  const navigation = useNavigation();

  const [xafAmount, setXafAmount]       = useState('');
  const [method, setMethod]             = useState('mtn_momo');
  const [loading, setLoading]           = useState(false);
  const [success, setSuccess]           = useState(null);
  const [error, setError]               = useState('');
  const [pendingTransId, setPendingTransId] = useState(null);
  const [pollStatus, setPollStatus]         = useState('');
  const pollRef                             = useRef(null);

  const parsedAmount = Number(xafAmount);
  const tcPreview = xafAmount !== '' && parsedAmount >= 100
    ? (parsedAmount / 10000).toFixed(4)
    : null;

  // Poll for payment confirmation
  useEffect(() => {
    if (!pendingTransId) return;

    let attempts = 0;
    const MAX = 36; // 3 minutes @ 5s intervals

    pollRef.current = setInterval(async () => {
      attempts++;
      try {
        const res = await getPaymentStatus(pendingTransId);
        const { status, new_balance, tc_amount, xaf_amount } = res.data || res;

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
          setError(status === 'FAILED'
            ? 'Payment was declined. Please try again.'
            : 'Payment link expired. Please try again.');
          setLoading(false);
        } else {
          setPollStatus(status === 'PENDING' ? 'Payment in progress…' : 'Waiting for payment…');
        }
      } catch { /* ignore poll errors */ }

      if (attempts >= MAX) {
        clearInterval(pollRef.current);
        setPendingTransId(null);
        setPollStatus('');
        setError('Payment timed out. If you completed payment, your wallet will be credited shortly.');
        setLoading(false);
      }
    }, 5000);

    return () => clearInterval(pollRef.current);
  }, [pendingTransId]);

  const handleSubmit = async () => {
    setError('');
    setSuccess(null);

    if (!xafAmount || parsedAmount < 100) {
      setError('Minimum deposit amount is 100 XAF.');
      return;
    }

    if (method === 'card') {
      setError('Card payments are not available at the moment.');
      return;
    }

    setLoading(true);
    try {
      const res = await topUp({ xaf_amount: parsedAmount, payment_method: method });
      const data = res.data || res;
      const { transId, link } = data;

      if (link) {
        // Open Fapshi payment page in device browser
        await Linking.openURL(link);
      }

      if (transId) {
        setPendingTransId(transId);
        setPollStatus('Waiting for payment…');
      }
    } catch (e) {
      const msg = e.message || 'Failed to generate payment link. Please try again.';
      setError(msg);
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Deposit to Wallet</Text>
        <Text style={styles.subtitle}>Pay via MTN MoMo or Orange Money</Text>

        {/* Success banner */}
        {success && (
          <View style={styles.successBanner}>
            <Text style={styles.successIcon}>✅</Text>
            <View style={styles.bannerBody}>
              <Text style={styles.successTitle}>Deposit successful!</Text>
              <Text style={styles.successText}>
                Credited <Text style={styles.bold}>{Number(success.tc_amount).toFixed(4)} TC</Text>
                {'\n'}New balance: <Text style={styles.bold}>{Number(success.new_balance).toFixed(4)} TC</Text>
              </Text>
              <TouchableOpacity style={styles.doneBtn} onPress={() => navigation.goBack()}>
                <Text style={styles.doneBtnText}>Back to Wallet</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Error banner */}
        {!!error && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorIcon}>⚠️</Text>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {/* Pending / polling banner */}
        {pendingTransId && !success && (
          <View style={styles.pendingBanner}>
            <Text style={styles.pendingIcon}>⏳</Text>
            <View style={styles.bannerBody}>
              <Text style={styles.pendingTitle}>{pollStatus || 'Waiting for payment…'}</Text>
              <Text style={styles.pendingText}>
                Complete the payment in the browser that just opened. This screen updates automatically.
              </Text>
            </View>
          </View>
        )}

        {/* Form — hidden after success */}
        {!success && (
          <>
            <Text style={styles.label}>Amount (XAF)</Text>
            <TextInput
              style={styles.input}
              value={xafAmount}
              onChangeText={(v) => { setXafAmount(v); setError(''); }}
              keyboardType="number-pad"
              placeholder="e.g. 10000"
              placeholderTextColor={colors.subtext}
              returnKeyType="done"
              editable={!pendingTransId}
            />
            {tcPreview ? (
              <Text style={styles.preview}>≈ {tcPreview} TC will be credited</Text>
            ) : (
              xafAmount !== '' && parsedAmount < 100
                ? <Text style={styles.previewWarn}>Minimum amount is 100 XAF</Text>
                : null
            )}

            <Text style={styles.label}>Payment Method</Text>
            <View style={styles.methodGrid}>
              {PAYMENT_METHODS.map((m) => (
                <TouchableOpacity
                  key={m.value}
                  style={[
                    styles.methodBtn,
                    method === m.value && m.available && styles.methodActive,
                    !m.available && styles.methodDisabled,
                  ]}
                  onPress={() => {
                    if (!m.available) {
                      setError('Card payments are not available at the moment.');
                      return;
                    }
                    setMethod(m.value);
                    setError('');
                  }}
                  disabled={!!pendingTransId}
                  activeOpacity={0.75}
                >
                  <Text style={[
                    styles.methodText,
                    method === m.value && m.available && styles.methodTextActive,
                    !m.available && styles.methodTextDisabled,
                  ]}>
                    {m.label}
                  </Text>
                  {!m.available && (
                    <Text style={styles.notAvailable}>Not available</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={[styles.submitBtn, (loading || !!pendingTransId) && styles.submitBtnDisabled]}
              onPress={handleSubmit}
              disabled={loading || !!pendingTransId}
              activeOpacity={0.8}
            >
              <Text style={styles.submitBtnText}>
                {pendingTransId
                  ? (pollStatus || 'Waiting for payment…')
                  : loading
                    ? 'Opening payment…'
                    : `Deposit${xafAmount ? ` ${parsedAmount.toLocaleString()} XAF` : ''}`}
              </Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  container: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl * 2 },

  title: { fontSize: fontSize.xl, fontWeight: '700', color: colors.text, marginBottom: 4 },
  subtitle: { fontSize: fontSize.sm, color: colors.subtext, marginBottom: spacing.lg },

  successBanner: {
    flexDirection: 'row', backgroundColor: '#E8F5E9', borderRadius: 12,
    padding: spacing.md, marginBottom: spacing.md, borderWidth: 1,
    borderColor: colors.success, gap: spacing.sm,
  },
  successIcon: { fontSize: 22 },
  bannerBody: { flex: 1 },
  successTitle: { fontSize: fontSize.md, fontWeight: '700', color: colors.success, marginBottom: 4 },
  successText: { fontSize: fontSize.sm, color: colors.text, lineHeight: 20 },
  bold: { fontWeight: '700' },
  doneBtn: {
    marginTop: spacing.sm, backgroundColor: colors.success, borderRadius: 8,
    paddingVertical: 8, paddingHorizontal: spacing.md, alignSelf: 'flex-start',
  },
  doneBtnText: { color: colors.white, fontWeight: '600', fontSize: fontSize.sm },

  errorBanner: {
    flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#FFF3F3',
    borderRadius: 12, padding: spacing.md, marginBottom: spacing.md,
    borderWidth: 1, borderColor: colors.danger, gap: spacing.sm,
  },
  errorIcon: { fontSize: 18 },
  errorText: { flex: 1, fontSize: fontSize.sm, color: colors.danger },

  pendingBanner: {
    flexDirection: 'row', backgroundColor: '#EFF6FF', borderRadius: 12,
    padding: spacing.md, marginBottom: spacing.md, borderWidth: 1,
    borderColor: '#3b82f6', gap: spacing.sm,
  },
  pendingIcon: { fontSize: 22 },
  pendingTitle: { fontSize: fontSize.md, fontWeight: '700', color: '#1d4ed8', marginBottom: 4 },
  pendingText: { fontSize: fontSize.sm, color: '#1e40af', lineHeight: 18 },

  label: {
    fontSize: fontSize.sm, fontWeight: '600', color: colors.text,
    marginBottom: 6, marginTop: spacing.md,
  },
  input: {
    borderWidth: 1.5, borderColor: colors.border, borderRadius: 10,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2,
    fontSize: fontSize.md, color: colors.text, backgroundColor: colors.white,
  },
  preview: { fontSize: fontSize.sm, color: colors.primary, marginTop: 4, fontWeight: '500' },
  previewWarn: { fontSize: fontSize.sm, color: colors.warning, marginTop: 4 },

  methodGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  methodBtn: {
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2,
    borderWidth: 1.5, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.white,
  },
  methodActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  methodDisabled: { opacity: 0.5 },
  methodText: { fontSize: fontSize.sm, color: colors.text, fontWeight: '500' },
  methodTextActive: { color: colors.white, fontWeight: '700' },
  methodTextDisabled: { color: colors.subtext },
  notAvailable: { fontSize: 10, color: '#9ca3af', marginTop: 2 },

  submitBtn: {
    marginTop: spacing.xl, backgroundColor: colors.primary,
    paddingVertical: 14, borderRadius: 12, alignItems: 'center',
  },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { fontSize: fontSize.lg, fontWeight: '700', color: colors.white },
});
