import React, { useEffect, useState } from 'react';
import {
  View, Text, FlatList, StyleSheet, TouchableOpacity,
  RefreshControl, Modal, TextInput, Alert, ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Card from '../components/Card';
import api from '../api/client';
import { colors, spacing, fontSize } from '../theme';

const fetchGoals = () => api.get('/savings/goals');
const createGoal = (data) => api.post('/savings/goals', data);
const depositToGoal = (id, data) => api.post(`/savings/goals/${id}/deposit`, data);

export default function SavingsScreen({ navigation }) {
  const [goals, setGoals]         = useState([]);
  const [loading, setLoading]     = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName]       = useState('');
  const [newTarget, setNewTarget]   = useState('');
  const [creating, setCreating]     = useState(false);

  const load = async () => {
    try {
      const res = await fetchGoals();
      setGoals(res.data || res || []);
    } catch {
      setGoals([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const handleCreate = async () => {
    if (!newName.trim()) return Alert.alert('Error', 'Goal name is required');
    if (!newTarget || Number(newTarget) < 100) return Alert.alert('Error', 'Minimum target is 100 XAF');

    setCreating(true);
    try {
      await createGoal({ name: newName.trim(), target_amount_xaf: Number(newTarget) });
      setShowCreate(false);
      setNewName('');
      setNewTarget('');
      await load();
    } catch (e) {
      Alert.alert('Error', e.message || 'Failed to create goal');
    } finally {
      setCreating(false);
    }
  };

  const progressPercent = (goal) => {
    if (!goal.target_tc || goal.target_tc === 0) return 0;
    return Math.min(100, Math.round((goal.current_tc / goal.target_tc) * 100));
  };

  const renderGoal = ({ item }) => {
    const pct = progressPercent(item);
    return (
      <Card style={styles.goalCard}>
        <View style={styles.goalHeader}>
          <Text style={styles.goalName}>{item.name}</Text>
          <Text style={styles.goalPct}>{pct}%</Text>
        </View>
        <View style={styles.progressBar}>
          <View style={[styles.progressFill, { width: `${pct}%` }]} />
        </View>
        <View style={styles.goalFooter}>
          <Text style={styles.goalSaved}>{Number(item.current_tc || 0).toFixed(2)} TC saved</Text>
          <Text style={styles.goalTarget}>Target: {Number(item.target_tc || 0).toFixed(2)} TC</Text>
        </View>
        {item.status === 'completed' && (
          <View style={styles.completedBadge}>
            <Text style={styles.completedText}>✅ Goal reached!</Text>
          </View>
        )}
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Savings</Text>
          <Text style={styles.subtitle}>Set goals and save consistently</Text>
        </View>
        <TouchableOpacity onPress={() => setShowCreate(true)} style={styles.addBtn}>
          <Ionicons name="add-circle" size={32} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <Text style={styles.loadingText}>Loading goals…</Text>
        </View>
      ) : (
        <FlatList
          data={goals}
          keyExtractor={(item) => String(item.id)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          renderItem={renderGoal}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyIcon}>🎯</Text>
              <Text style={styles.emptyTitle}>No savings goals yet</Text>
              <Text style={styles.emptyText}>Create a goal to start saving towards something meaningful.</Text>
              <TouchableOpacity style={styles.emptyBtn} onPress={() => setShowCreate(true)}>
                <Text style={styles.emptyBtnText}>Create Goal</Text>
              </TouchableOpacity>
            </View>
          }
          contentContainerStyle={goals.length === 0 && styles.flatListEmpty}
        />
      )}

      {/* Create Goal Modal */}
      <Modal visible={showCreate} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>New Savings Goal</Text>

            <Text style={styles.modalLabel}>Goal name</Text>
            <TextInput
              style={styles.modalInput}
              value={newName}
              onChangeText={setNewName}
              placeholder="e.g. School fees, New phone"
              placeholderTextColor={colors.subtext}
            />

            <Text style={styles.modalLabel}>Target amount (XAF)</Text>
            <TextInput
              style={styles.modalInput}
              value={newTarget}
              onChangeText={setNewTarget}
              keyboardType="number-pad"
              placeholder="e.g. 50000"
              placeholderTextColor={colors.subtext}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnSecondary]}
                onPress={() => { setShowCreate(false); setNewName(''); setNewTarget(''); }}
              >
                <Text style={styles.modalBtnTextSecondary}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnPrimary, creating && styles.btnDisabled]}
                onPress={handleCreate}
                disabled={creating}
              >
                <Text style={styles.modalBtnTextPrimary}>{creating ? 'Creating…' : 'Create'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start',
    padding: spacing.md, paddingBottom: 0,
  },
  title: { fontSize: fontSize.xxl, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: fontSize.sm, color: colors.subtext, marginTop: 2 },
  addBtn: { padding: spacing.xs },

  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: colors.subtext, fontSize: fontSize.md },

  goalCard: { marginHorizontal: spacing.md, marginTop: spacing.md },
  goalHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.sm },
  goalName: { fontSize: fontSize.lg, fontWeight: '600', color: colors.text, flex: 1 },
  goalPct: { fontSize: fontSize.md, fontWeight: '700', color: colors.primary },

  progressBar: {
    height: 8, backgroundColor: '#e5e7eb', borderRadius: 4, overflow: 'hidden', marginBottom: spacing.sm,
  },
  progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: 4 },

  goalFooter: { flexDirection: 'row', justifyContent: 'space-between' },
  goalSaved: { fontSize: fontSize.sm, color: colors.text, fontWeight: '500' },
  goalTarget: { fontSize: fontSize.sm, color: colors.subtext },

  completedBadge: {
    marginTop: spacing.sm, backgroundColor: '#E8F5E9', borderRadius: 6,
    padding: spacing.xs, alignItems: 'center',
  },
  completedText: { fontSize: fontSize.sm, color: colors.success, fontWeight: '600' },

  flatListEmpty: { flex: 1 },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  emptyIcon: { fontSize: 56, marginBottom: spacing.md },
  emptyTitle: { fontSize: fontSize.xl, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  emptyText: { fontSize: fontSize.md, color: colors.subtext, textAlign: 'center', marginBottom: spacing.xl },
  emptyBtn: {
    backgroundColor: colors.primary, paddingVertical: 12, paddingHorizontal: spacing.xl,
    borderRadius: 12,
  },
  emptyBtnText: { color: colors.white, fontWeight: '700', fontSize: fontSize.md },

  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: colors.background, borderRadius: 20, padding: spacing.lg,
    paddingBottom: spacing.xl * 2,
  },
  modalTitle: { fontSize: fontSize.xl, fontWeight: '700', color: colors.text, marginBottom: spacing.lg },
  modalLabel: { fontSize: fontSize.sm, fontWeight: '600', color: colors.text, marginBottom: 6 },
  modalInput: {
    borderWidth: 1.5, borderColor: colors.border, borderRadius: 10,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2,
    fontSize: fontSize.md, color: colors.text, backgroundColor: colors.white,
    marginBottom: spacing.md,
  },
  modalActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  modalBtn: { flex: 1, paddingVertical: 13, borderRadius: 10, alignItems: 'center' },
  modalBtnPrimary: { backgroundColor: colors.primary },
  modalBtnSecondary: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.border },
  modalBtnTextPrimary: { color: colors.white, fontWeight: '700', fontSize: fontSize.md },
  modalBtnTextSecondary: { color: colors.text, fontWeight: '600', fontSize: fontSize.md },
  btnDisabled: { opacity: 0.6 },
});
