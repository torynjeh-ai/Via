const { body } = require('express-validator');
const { query, pool } = require('../config/database');
const { validate } = require('../middleware/validate');
const { collect, getTransactionStatus, normalizeStatus } = require('../services/paymentService');
const { sendNotificationToUser } = require('../services/notificationService');
const { processPayout, checkAndAutoCompleteCircle } = require('../services/payoutQueueService');
const { isLateContribution, calculatePenalty, distributePenaltyPool } = require('../services/contributionReminderService');
const walletService = require('../services/walletService');
const { recalculateTrustScore } = require('../services/trustScoreService');
const logger = require('../utils/logger');

const TC_TO_XAF = 10000;

/**
 * Get the current payout date for a group (used to check deadline).
 */
const getCurrentPayoutDate = async (groupId) => {
  const res = await query(
    `SELECT payout_date FROM payouts WHERE group_id = $1 AND status = 'current' LIMIT 1`,
    [groupId]
  );
  return res.rows[0]?.payout_date || null;
};

/**
 * After a successful contribution, check if all members have paid.
 * If so, automatically disburse the current payout.
 */
const checkAndAutoDisburse = async (groupId, cycleNumber) => {
  const memberCountRes = await query(
    `SELECT COUNT(*) as total FROM members WHERE group_id = $1 AND status = 'approved'`,
    [groupId]
  );
  const totalMembers = Number(memberCountRes.rows[0].total);

  const contribCountRes = await query(
    `SELECT COUNT(*) as paid FROM contributions
     WHERE group_id = $1 AND cycle_number = $2 AND status = 'completed'`,
    [groupId, cycleNumber]
  );
  const paidCount = Number(contribCountRes.rows[0].paid);

  if (paidCount < totalMembers) return;

  const currentPayoutRes = await query(
    `SELECT id FROM payouts WHERE group_id = $1 AND status = 'current' LIMIT 1`,
    [groupId]
  );
  if (!currentPayoutRes.rows[0]) return;

  await processPayout(currentPayoutRes.rows[0].id);
  await checkAndAutoCompleteCircle(groupId);
};

const contribute = [
  body('payment_method').isIn(['mtn_momo', 'orange_money', 'tc_wallet']).withMessage('Invalid payment method'),
  validate,
  async (req, res, next) => {
    try {
      const { id: groupId } = req.params;
      const { payment_method } = req.body;

      const groupRes = await query('SELECT * FROM groups WHERE id = $1', [groupId]);
      const group = groupRes.rows[0];
      if (!group) return res.status(404).json({ success: false, message: 'Group not found' });
      if (group.status !== 'active') return res.status(400).json({ success: false, message: 'Group is not active' });
      if (group.group_type === 'flexible') return res.status(400).json({ success: false, message: 'Use POST /groups/:id/flexible-contributions for flexible groups' });

      const memberRes = await query(
        `SELECT * FROM members WHERE group_id = $1 AND user_id = $2 AND status = 'approved'`,
        [groupId, req.user.id]
      );
      if (!memberRes.rows[0]) return res.status(403).json({ success: false, message: 'Not a group member' });

      // Determine current cycle number
      const cycleRes = await query(
        `SELECT COALESCE(MAX(cycle_number), 0) + 1 as cycle FROM contributions WHERE group_id = $1`,
        [groupId]
      );
      const cycleNumber = cycleRes.rows[0].cycle;

      const paidRes = await query(
        `SELECT id FROM contributions WHERE group_id = $1 AND user_id = $2 AND cycle_number = $3 AND status = 'completed'`,
        [groupId, req.user.id, cycleNumber]
      );
      if (paidRes.rows[0]) return res.status(409).json({ success: false, message: 'Already contributed this cycle' });

      // ── Check if late and calculate total due ─────────────────────────────
      const payoutDate = await getCurrentPayoutDate(groupId);
      const hasPenaltyConfig = group.late_penalty_value && Number(group.late_penalty_value) > 0;
      const late = hasPenaltyConfig && payoutDate
        ? isLateContribution(payoutDate, group.deadline_days_before || 2)
        : false;

      const penaltyAmount = late
        ? calculatePenalty(Number(group.contribution_amount), group.late_penalty_type || 'fixed', Number(group.late_penalty_value))
        : 0;

      const totalDue = Number(group.contribution_amount) + Number(penaltyAmount);

      // ── Insert contribution record — ON CONFLICT prevents double-submission ─
      const contribRes = await query(
        `INSERT INTO contributions (group_id, user_id, amount, cycle_number, payment_method, is_late, penalty_amount)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [groupId, req.user.id, totalDue, cycleNumber, payment_method, late, penaltyAmount]
      );
      if (!contribRes.rows[0]) {
        return res.status(409).json({ success: false, message: 'Already contributed this cycle' });
      }
      const contribId = contribRes.rows[0].id;

      // ── TC wallet branch ───────────────────────────────────────────────────
      if (payment_method === 'tc_wallet') {
        const tcAmount = totalDue / TC_TO_XAF;
        const walletResult = await walletService.payContribution({
          userId: req.user.id,
          groupId,
          cycleNumber,
          tcAmount,
        });

        if (!walletResult.success) {
          await query(`UPDATE contributions SET status = 'failed' WHERE id = $1`, [contribId]);
          // Give a clear message if it's a balance issue on a late payment
          const message = late && walletResult.message?.includes('balance')
            ? `Insufficient balance. You owe ${totalDue.toLocaleString()} XAF (${group.contribution_amount.toLocaleString()} contribution + ${penaltyAmount.toLocaleString()} late penalty).`
            : walletResult.message;
          return res.status(400).json({ success: false, message });
        }

        await query(
          `UPDATE contributions SET status = 'completed', paid_at = NOW() WHERE id = $1`,
          [contribId]
        );

        // Notify admin
        const adminRes = await query(`SELECT user_id FROM members WHERE group_id = $1 AND role = 'admin'`, [groupId]);
        if (adminRes.rows[0]) {
          await sendNotificationToUser({
            userId: adminRes.rows[0].user_id,
            title: late ? '⚠️ Late Contribution Received' : 'New Contribution',
            message: late
              ? `${req.user.name} paid ${totalDue.toLocaleString()} XAF (includes ${penaltyAmount.toLocaleString()} XAF late penalty) via TC wallet`
              : `${req.user.name} has contributed ${group.contribution_amount} XAF via TC wallet`,
            type: 'contribution',
            groupId,
          });
        }

        // Notify the late payer
        if (late) {
          await sendNotificationToUser({
            userId: req.user.id,
            title:  '⚠️ Late Contribution Penalty Applied',
            message: `Your contribution of ${totalDue.toLocaleString()} XAF included a ${penaltyAmount.toLocaleString()} XAF late penalty. The penalty has been distributed to other group members.`,
            type:   'contribution',
            groupId,
          });
          // Distribute penalty to other members
          await distributePenaltyPool(groupId, cycleNumber, penaltyAmount, req.user.id);
        }

        await checkAndAutoDisburse(groupId, cycleNumber);
        recalculateTrustScore(req.user.id).catch(() => {});

        return res.json({
          success: true,
          message: late
            ? `Late contribution of ${totalDue.toLocaleString()} XAF processed (includes ${penaltyAmount.toLocaleString()} XAF penalty)`
            : 'Contribution successful',
          data: {
            contributionId: contribId,
            payment_method: 'tc_wallet',
            is_late: late,
            penalty_amount: penaltyAmount,
            total_paid: totalDue,
          },
        });
      }

      // ── Mobile money branch — MeSomb STK push ────────────────────────────
      // User must supply their MoMo phone number
      const phone = req.body.phone || req.user.phone;
      if (!phone) {
        return res.status(400).json({ success: false, message: 'Phone number required for MoMo payment' });
      }

      const externalId = `contrib-${contribId.replace(/-/g, '').substring(0, 20)}-${Date.now()}`;

      const result = await collect({
        amount:     totalDue,
        phone,
        service:    payment_method,
        externalId,
        message:    late
          ? `Via contribution + penalty - ${group.name}`
          : `Via contribution - ${group.name}`,
      });

      // If immediately successful
      if (result.success && normalizeStatus(result.status) === 'SUCCESSFUL') {
        await query(
          `UPDATE contributions SET status = 'completed', paid_at = NOW() WHERE id = $1`,
          [contribId]
        );
        await checkAndAutoDisburse(groupId, cycleNumber);
        recalculateTrustScore(req.user.id).catch(() => {});
        return res.json({
          success: true,
          message: 'Contribution successful',
          data: { contributionId: contribId, payment_method, is_late: late, penalty_amount: penaltyAmount, total_paid: totalDue },
        });
      }

      // Pending — user approves on phone, frontend polls confirmContribution
      return res.json({
        success: true,
        message: 'Please approve the payment prompt on your phone.',
        data: {
          contributionId: contribId,
          transId:        result.transId || externalId,
          payment_method,
          is_late:        late,
          penalty_amount: penaltyAmount,
          total_due:      totalDue,
          pending:        true,
        },
      });
    } catch (error) { next(error); }
  },
];

// GET /groups/:id/contributions
const getContributions = async (req, res, next) => {
  try {
    const result = await query(
      `SELECT c.*, u.name, u.phone FROM contributions c
       JOIN users u ON c.user_id = u.id
       WHERE c.group_id = $1 ORDER BY c.created_at DESC`,
      [req.params.id]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
};

// GET /groups/:id/contribution-info — returns amount due including any penalty
const getContributionInfo = async (req, res, next) => {
  try {
    const { id: groupId } = req.params;

    const groupRes = await query('SELECT * FROM groups WHERE id = $1', [groupId]);
    const group = groupRes.rows[0];
    if (!group) return res.status(404).json({ success: false, message: 'Group not found' });

    const payoutDate = await getCurrentPayoutDate(groupId);

    // Only apply penalty if the group has penalty settings configured
    const hasPenaltyConfig = group.late_penalty_value && Number(group.late_penalty_value) > 0;
    const late = hasPenaltyConfig && payoutDate
      ? isLateContribution(payoutDate, group.deadline_days_before || 2)
      : false;

    const penaltyAmount = late
      ? calculatePenalty(Number(group.contribution_amount), group.late_penalty_type || 'fixed', Number(group.late_penalty_value))
      : 0;

    const deadlineDate = payoutDate && hasPenaltyConfig
      ? (() => {
          const d = new Date(payoutDate);
          d.setDate(d.getDate() - (group.deadline_days_before || 2));
          return d;
        })()
      : null;

    res.json({
      success: true,
      data: {
        contribution_amount: Number(group.contribution_amount),
        is_late:             late,
        penalty_amount:      Number(penaltyAmount),
        total_due:           Number(group.contribution_amount) + Number(penaltyAmount),
        deadline_date:       deadlineDate,
        payout_date:         payoutDate,
      },
    });
  } catch (error) { next(error); }
};

module.exports = { contribute, getContributions, getContributionInfo, confirmContribution };

/**
 * POST /groups/:id/contribute/confirm
 * Called by frontend while polling — checks MeSomb status and marks contribution completed.
 */
async function confirmContribution(req, res, next) {
  try {
    const { id: groupId } = req.params;
    const { contributionId, transId } = req.body;

    if (!contributionId || !transId) {
      return res.status(400).json({ success: false, message: 'contributionId and transId are required' });
    }

    const contribRes = await query(
      `SELECT * FROM contributions WHERE id = $1 AND group_id = $2 AND user_id = $3`,
      [contributionId, groupId, req.user.id]
    );
    const contrib = contribRes.rows[0];
    if (!contrib) return res.status(404).json({ success: false, message: 'Contribution not found' });
    if (contrib.status === 'completed') {
      return res.json({ success: true, message: 'Already confirmed', data: { contributionId } });
    }

    // Poll MeSomb for transaction status
    const mesombTx = await getTransactionStatus(transId).catch(() => null);
    const status = normalizeStatus(mesombTx?.status || 'PENDING');

    if (status === 'SUCCESSFUL') {
      await query(
        `UPDATE contributions SET status = 'completed', transaction_id = $1, paid_at = NOW() WHERE id = $2`,
        [transId, contributionId]
      );

      const groupRes = await query('SELECT * FROM groups WHERE id = $1', [groupId]);
      const group = groupRes.rows[0];
      const cycleNumber = contrib.cycle_number;
      const late = contrib.is_late;
      const penaltyAmount = Number(contrib.penalty_amount || 0);
      const totalDue = Number(contrib.amount);

      const adminRes = await query(`SELECT user_id FROM members WHERE group_id = $1 AND role = 'admin'`, [groupId]);
      if (adminRes.rows[0]) {
        await sendNotificationToUser({
          userId: adminRes.rows[0].user_id,
          title: late ? '⚠️ Late Contribution Received' : 'New Contribution',
          message: late
            ? `${req.user.name} paid ${totalDue.toLocaleString()} XAF (includes ${penaltyAmount.toLocaleString()} XAF late penalty)`
            : `${req.user.name} has contributed ${group?.contribution_amount} XAF`,
          type: 'contribution',
          groupId,
        });
      }

      if (late) {
        await sendNotificationToUser({
          userId: req.user.id,
          title: '⚠️ Late Contribution Penalty Applied',
          message: `Your contribution included a ${penaltyAmount.toLocaleString()} XAF late penalty distributed to other members.`,
          type: 'contribution',
          groupId,
        });
        await distributePenaltyPool(groupId, cycleNumber, penaltyAmount, req.user.id);
      }

      await checkAndAutoDisburse(groupId, cycleNumber);
      recalculateTrustScore(req.user.id).catch(() => {});

      return res.json({
        success: true,
        message: 'Contribution confirmed',
        data: { contributionId, status: 'completed' },
      });
    }

    if (status === 'FAILED' || status === 'EXPIRED') {
      await query(`UPDATE contributions SET status = 'failed' WHERE id = $1`, [contributionId]);
      return res.status(400).json({
        success: false,
        message: status === 'FAILED' ? 'Payment was declined.' : 'Payment request expired.',
      });
    }

    return res.json({ success: true, data: { status, contributionId } });
  } catch (error) { next(error); }
}
