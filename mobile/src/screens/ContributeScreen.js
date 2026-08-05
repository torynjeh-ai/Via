import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, Alert, TouchableOpacity, ScrollView, Linking,
} from 'react-native';
import Button from '../components/Button';
import { contribute, getContributionInfo, confirmContribution } from '../api/groups';
import { getContributionReceipt } from '../api/receipts';
import { colors, spacing, fontSize } from '../theme';

const METHODS = [
  { key: 'mtn_momo',     label: 'MTN Mobile Money', color: '#FFCC00', available: true },
  { key: 'orange_money', label: 'Orange Money',      color: '#FF6600', available: true },
  { key: 'tc_wallet',    label: 'TC Wallet',         color: '#6C63FF', available: true },
  { key: 'card',         label: '💳 Card',            color: '#6b7280', available: false },
];

export default function ContributeScreen({ route, navigation }) {
  const { groupId, amount } = route.params;

  const [method, setMethod]           = useState('mtn_momo');
  const [loading, setLoading]         = useState(false);
  const [infoLoading, setInfoLoading] = useState(true);
  const [info, setInfo]               = useState(null);
  const [error, setError]             = useState('');
  const [receipt, setReceipt]         = useState(null);

  // Fapshi pending state
  const [pendingData, setPendingData] = useState(null);
  const [pollStatus, setPollStatus]   = useState('');
  const pollRef = useRef(null);

  useEffect(() => {
    getContributionInfo(groupId)
      .then(r => setInfo(r.data || r))
      .catch(() => setInfo({ contribution_amount: amount || 0, is_late: false, penalty_amount: 0, total_due: amount || 0 }))
      .finally(() => setInfoLoading(false));
  }, [groupId]);

  // Poll for Fapshi confirmation
  useEffect(() => {
    if (!pendingData) return;

    let attempts = 0;
    const MAX = 24; // 2 minutes

    pollRef.current = setInterval(async () => {
      attempts++;
      try {
        const res = await confirmContribution(groupId, {
          contributionId: pendingData.contributionId,
          transId: pendingData.transId,
        });

        const resData = res.data || res;
        const status = resData.status;

        if (resData.success || (!status || status === 'completed' || status === 'SUCCESSFUL')) {
          clearInterval(pollRef.current);
          setPendingData(null);
          setPollStatus('');
          setLoading(false);
          try {
            const receiptRes = await getContributionReceipt(pendingData.contributionId);
            setReceipt(receiptRes.data || receiptRes);
          } catch {
            navigation.replace('GroupDetail', { id: groupId });
          }
        } else if (status === 'FAILED' || status === 'EXPIRED') {
          clearInterval(pollRef.current);
          setPendingData(null);
          setPollStatus('');
          setError(status === 'FAILED' ? 'Payment was declined.' : 'Payment request expired.');
          setLoading(false);
        } else {
          setPollStatus(status === 'PENDING' ? 'Waiting for your approval…' : 'Sending payment request…');
        }
      } catch (err) {
        if (err.message && (err.message.includes('declined') || err.message.includes('expired'))) {
          clearInterval(pollRef.current);
          setPendingData(null);
          setPollStatus('');
          setError(err.message);
          setLoading(false);
        }
      }

      if (attempts >= MAX) {
        clearInterval(pollRef.current);
        setPendingData(null);
        setPollStatus('');
        setError('Payment timed out. Please check your phone and try again.');
        setLoading(false);
      }
    }, 5000);

    return () => clearInterval(pollRef.current);
  }, [pendingData]);

  const handleContribute = async () => {
    if (method === 'card') {
      setError('Card payments are not available at the moment.');
      return;
    }

    setError('');
    setLoading(true);

    try {
      const res = await contribute(groupId, { payment_method: method });
      const data = res.data || res;

      if (data.pending && data.transId) {
        // Fapshi — open payment link in browser and poll
        if (data.link) {
          await Linking.openURL(data.link);
        }
        setPendingData({ contributionId: data.contributionId, transId: data.transId });
        setPollStatus('Waiting for payment…');
      } else {
        // TC wallet — immediate completion
        setLoading(false);
        try {
          const receiptRes = await getContributionReceipt(data.contributionId);
          setReceipt(receiptRes.data || receiptRes);
        } catch {
          Alert.alert('Success', 'Contribution recorded successfully!');
          navigation.replace('GroupDetail', { id: groupId });
        }
      }
    } catch (e) {
      setError(e.message || 'Payment failed. Please try again.');
      setLoading(false);
    }
  };

  if (infoLoading) {
    return (
      <View style={styles.center}>
        <Text style={styles.loadingText}>Loading…</Text>
      </View>
    );
  }

  // Show receipt screen
  if (receipt) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <View style={styles.receiptCard}>
          <Text style={styles.receiptIcon}>✅</Text>
          <Text style={styles.receiptTitle}>Contribution Successful!</Text>
          <Text style={styles.receiptDetail}>Amount: {Number(receipt.xaf_amount || info?.total_due || 0).toLocaleString()} XAF</Text>
          <Text style={styles.receiptDetail}>Date: {receipt.created_at ? new Date(receipt.created_at).toLocaleDateString() : 'Now'}</Text>
        </View>
        <Button title="Back to Group" onPress={() => navigation.replace('GroupDetail', { id: groupId })} style={styles.btn} />
      </ScrollView>
    );
  }

  const totalDue      = info?.total_due || amount || 0;
  const isLate        = info?.is_late || false;
  const penaltyAmount = info?.penalty_amount || 0;
  const baseAmount    = info?.contribution_amount || amount || 0;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Make Contribution</Text>

      {/* Amount card */}
      <View style={[styles.amountCard, isLate && styles.amountCardLate]}>
        <Text style={styles.amountLabel}>Amount to Pay</Text>
        <Text style={styles.amountValue}>{Number(totalDue).toLocaleString()} XAF</Text>
        {isLate && (
          <View style={styles.breakdownBox}>
            <View style={styles.breakdownRow}>
              <Text style={styles.breakdownLabel}>Contribution</Text>
              <Text style={styles.breakdownAmount}>{Number(baseAmount).toLocaleString()} XAF</Text>
            </View>
            <View style={styles.breakdownRow}>
              <Text style={[styles.breakdownLabel, { color: colors.danger }]}>⚠️ Late penalty</Text>
              <Text style={[styles.breakdownAmount, { color: colors.danger }]}>+ {Number(penaltyAmount).toLocaleString()} XAF</Text>
            </View>
            <View style={[styles.breakdownRow, styles.breakdownTotal]}>
              <Text style={styles.breakdownLabel}>Total due</Text>
              <Text style={styles.breakdownAmount}>{Number(totalDue).toLocaleString()} XAF</Text>
            </View>
          </View>
        )}
      </View>

      {isLate && (
        <View style={styles.lateWarning}>
          <Text style={styles.lateText}>
            ⚠️ Your payment is past the deadline. A penalty of {Number(penaltyAmount).toLocaleString()} XAF has been added.
          </Text>
        </View>
      )}

      {!!error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* Pending banner */}
      {pendingData && (
        <View style={styles.pendingBanner}>
          <Text style={styles.pendingTitle}>⏳ {pollStatus || 'Waiting for payment…'}</Text>
          <Text style={styles.pendingText}>
            Complete the payment in the browser. This screen updates automatically.
          </Text>
        </View>
      )}

      <Text style={styles.label}>Select Payment Method</Text>
      {METHODS.map((m) => (
        <TouchableOpacity
          key={m.key}
          style={[
            styles.methodCard,
            method === m.key && m.available && { borderColor: m.color, borderWidth: 2 },
            !m.available && styles.methodDisabled,
          ]}
          onPress={() => {
            if (!m.available) {
              setError('Card payments are not available at the moment.');
              return;
            }
            setMethod(m.key);
            setError('');
          }}
          disabled={!!pendingData}
        >
          <View style={[styles.dot, { backgroundColor: m.color }]} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.methodLabel, !m.available && { color: colors.subtext }]}>{m.label}</Text>
            {!m.available && <Text style={styles.notAvailable}>Not available</Text>}
          </View>
          {method === m.key && m.available && <Text style={styles.check}>✓</Text>}
        </TouchableOpacity>
      ))}

      <Button
        title={pendingData
          ? (pollStatus || 'Waiting for payment…')
          : `Pay ${Number(totalDue).toLocaleString()} XAF`}
        onPress={handleContribute}
        loading={loading && !pendingData}
        disabled={!!pendingData}
        style={styles.btn}
      />
      <Button title="Cancel" onPress={() => navigation.goBack()} variant="outline" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: colors.subtext, fontSize: fontSize.md },

  title: { fontSize: fontSize.xl, fontWeight: '700', color: colors.text, marginBottom: spacing.md },

  amountCard: {
    backgroundColor: colors.white, borderRadius: 12, padding: spacing.md,
    marginBottom: spacing.md, borderWidth: 1.5, borderColor: colors.border,
  },
  amountCardLate: { borderColor: colors.danger },
  amountLabel: { fontSize: fontSize.sm, color: colors.subtext, marginBottom: 4 },
  amountValue: { fontSize: 36, fontWeight: '700', color: colors.primary },

  breakdownBox: { marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  breakdownLabel: { fontSize: fontSize.sm, color: colors.text },
  breakdownAmount: { fontSize: fontSize.sm, fontWeight: '600', color: colors.text },
  breakdownTotal: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 4, marginTop: 4 },

  lateWarning: {
    backgroundColor: '#FFF3CD', borderRadius: 8, padding: spacing.sm,
    marginBottom: spacing.md, borderWidth: 1, borderColor: '#FFC107',
  },
  lateText: { fontSize: fontSize.sm, color: '#856404' },

  errorBanner: {
    backgroundColor: '#FFF3F3', borderRadius: 8, padding: spacing.sm,
    marginBottom: spacing.md, borderWidth: 1, borderColor: colors.danger,
  },
  errorText: { fontSize: fontSize.sm, color: colors.danger },

  pendingBanner: {
    backgroundColor: '#EFF6FF', borderRadius: 8, padding: spacing.md,
    marginBottom: spacing.md, borderWidth: 1, borderColor: '#3b82f6',
  },
  pendingTitle: { fontSize: fontSize.md, fontWeight: '700', color: '#1d4ed8', marginBottom: 4 },
  pendingText: { fontSize: fontSize.sm, color: '#1e40af' },

  label: { fontSize: fontSize.md, fontWeight: '600', color: colors.text, marginBottom: spacing.sm },
  methodCard: {
    flexDirection: 'row', alignItems: 'center', padding: spacing.md,
    borderRadius: 12, backgroundColor: colors.white, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border,
  },
  methodDisabled: { opacity: 0.5 },
  dot: { width: 16, height: 16, borderRadius: 8, marginRight: spacing.sm },
  methodLabel: { fontSize: fontSize.lg, color: colors.text },
  notAvailable: { fontSize: 10, color: '#9ca3af', marginTop: 2 },
  check: { fontSize: fontSize.lg, color: colors.success, fontWeight: '700' },
  btn: { marginTop: spacing.xl, marginBottom: spacing.sm },

  receiptCard: {
    backgroundColor: colors.white, borderRadius: 12, padding: spacing.xl,
    alignItems: 'center', marginBottom: spacing.xl, borderWidth: 1.5, borderColor: colors.success,
  },
  receiptIcon: { fontSize: 48, marginBottom: spacing.md },
  receiptTitle: { fontSize: fontSize.xl, fontWeight: '700', color: colors.success, marginBottom: spacing.sm },
  receiptDetail: { fontSize: fontSize.md, color: colors.text, marginBottom: 4 },
});
