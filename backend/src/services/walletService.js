const crypto = require('crypto');
const { pool } = require('../config/database');
const { sendNotificationToUser } = require('./notificationService');
const exchangeRateService = require('./exchangeRateService');

const TC_TO_XAF = 10000; // 1 TC = 10,000 XAF (fixed)

// Withdrawal and transfer limits (verified users only)
const LIMITS = {
  SINGLE_MAX: 200, // TC
  DAILY_MAX: 500, // TC
  MONTHLY_MAX: 2000, // TC
};

/**
 * Initialize wallet for a new user
 * @param {string} userId
 * @param {object} client - optional DB client for use inside a transaction
 */
const initWallet = async (userId, client = null) => {
  const db = client || pool;
  // tc_balance defaults to 0.00000000 via migration, so no explicit insert needed
  // This is a no-op but kept for API consistency
  return { success: true };
};

/**
 * Get wallet info: balance, wallet_code, preferred_currency
 * @param {string} userId
 */
const getWallet = async (userId) => {
  const result = await pool.query(
    'SELECT tc_balance, wallet_code, preferred_currency FROM users WHERE id = $1',
    [userId]
  );
  
  if (!result.rows[0]) {
    throw new Error('User not found');
  }

  let { tc_balance, wallet_code, preferred_currency } = result.rows[0];

  if (!wallet_code) {
    wallet_code = await activateWalletCode(userId);
  }

  // Fetch live exchange rates to include in wallet response
  let rates = {};
  try {
    const exchangeRateService = require('./exchangeRateService');
    rates = await exchangeRateService.getRates();
  } catch { /* rates stay empty, frontend falls back to XAF */ }

  return {
    tc_balance: parseFloat(tc_balance),
    wallet_code,
    preferred_currency: preferred_currency || 'XAF',
    rates,
  };
};

/**
 * Generate or return existing wallet_code
 * @param {string} userId
 */
const activateWalletCode = async (userId) => {
  // Check if already exists
  const existing = await pool.query('SELECT wallet_code FROM users WHERE id = $1', [userId]);
  if (existing.rows[0]?.wallet_code) {
    return existing.rows[0].wallet_code;
  }

  // Generate unique code: VIA-[A-Z0-9]{5}
  let code = null;
  let attempts = 0;
  const MAX_ATTEMPTS = 5;

  while (attempts < MAX_ATTEMPTS) {
    code = generateWalletCode();
    try {
      const result = await pool.query(
        'UPDATE users SET wallet_code = $1 WHERE id = $2 RETURNING wallet_code',
        [code, userId]
      );
      return result.rows[0].wallet_code;
    } catch (err) {
      if (err.code === '23505') { // unique violation
        attempts++;
        continue;
      }
      throw err;
    }
  }

  throw new Error('Failed to generate unique wallet code after maximum attempts');
};

/**
 * Generate a wallet code in format VIA-XXXXX
 */
const generateWalletCode = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = crypto.randomBytes(5);
  let code = 'VIA-';
  for (let i = 0; i < 5; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
};

/**
 * Check withdrawal/transfer limits
 * @param {object} params - { userId, tcAmount, isVerified }
 * @returns {object} { allowed, reason?, limitType?, currentTotal?, limit?, resetsAt? }
 */
const checkLimits = async ({ userId, tcAmount, isVerified }) => {
  // Require profile complete
  if (!isVerified) {
    return {
      allowed: false,
      reason: 'Identity verification required',
      limitType: 'profile_incomplete',
    };
  }

  // Single transaction max
  if (tcAmount > LIMITS.SINGLE_MAX) {
    return {
      allowed: false,
      reason: `Single transaction limit is ${LIMITS.SINGLE_MAX} TC`,
      limitType: 'single',
      limit: LIMITS.SINGLE_MAX,
    };
  }

  // Calculate rolling daily total (current calendar day UTC)
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setUTCHours(23, 59, 59, 999);

  const dailyResult = await pool.query(
    `SELECT COALESCE(SUM(tc_amount), 0) as total
     FROM wallet_transactions
     WHERE user_id = $1
       AND type IN ('withdrawal', 'transfer_out')
       AND status = 'completed'
       AND created_at >= $2
       AND created_at <= $3`,
    [userId, todayStart, todayEnd]
  );
  const dailyTotal = parseFloat(dailyResult.rows[0].total);

  if (dailyTotal + tcAmount > LIMITS.DAILY_MAX) {
    const tomorrowMidnight = new Date(todayStart);
    tomorrowMidnight.setUTCDate(tomorrowMidnight.getUTCDate() + 1);
    return {
      allowed: false,
      reason: `Daily limit of ${LIMITS.DAILY_MAX} TC would be exceeded`,
      limitType: 'daily',
      currentTotal: dailyTotal,
      limit: LIMITS.DAILY_MAX,
      resetsAt: tomorrowMidnight.toISOString(),
    };
  }

  // Calculate rolling monthly total (current calendar month UTC)
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const monthEnd = new Date(monthStart);
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
  monthEnd.setUTCMilliseconds(-1);

  const monthlyResult = await pool.query(
    `SELECT COALESCE(SUM(tc_amount), 0) as total
     FROM wallet_transactions
     WHERE user_id = $1
       AND type IN ('withdrawal', 'transfer_out')
       AND status = 'completed'
       AND created_at >= $2
       AND created_at <= $3`,
    [userId, monthStart, monthEnd]
  );
  const monthlyTotal = parseFloat(monthlyResult.rows[0].total);

  if (monthlyTotal + tcAmount > LIMITS.MONTHLY_MAX) {
    const nextMonthStart = new Date(monthStart);
    nextMonthStart.setUTCMonth(nextMonthStart.getUTCMonth() + 1);
    return {
      allowed: false,
      reason: `Monthly limit of ${LIMITS.MONTHLY_MAX} TC would be exceeded`,
      limitType: 'monthly',
      currentTotal: monthlyTotal,
      limit: LIMITS.MONTHLY_MAX,
      resetsAt: nextMonthStart.toISOString(),
    };
  }

  return { allowed: true };
};

/**
 * Top-up: credit TC from fiat payment
 * @param {object} params - { userId, xafAmount, paymentMethod, phone }
 */
const topUp = async ({ userId, xafAmount, paymentMethod, phone }) => {
  // Validate minimum
  if (xafAmount < 100) {
    return {
      success: false,
      message: 'Minimum top-up amount is 100 XAF',
      code: 'AMOUNT_TOO_SMALL',
    };
  }

  const tcAmount = xafAmount / TC_TO_XAF;

  // Process payment first
  const payment = await processPayment({
    method: paymentMethod,
    phone,
    amount: xafAmount,
    reference: `topup-${userId}-${Date.now()}`,
    description: 'Via wallet top-up',
  });

  if (!payment.success) {
    return {
      success: false,
      message: payment.message || 'Payment failed',
      code: 'PAYMENT_FAILED',
    };
  }

  // Credit wallet in transaction
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      'UPDATE users SET tc_balance = tc_balance + $1 WHERE id = $2',
      [tcAmount, userId]
    );

    await client.query(
      `INSERT INTO wallet_transactions 
       (user_id, type, tc_amount, xaf_amount, payment_method, external_tx_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, 'top_up', tcAmount, xafAmount, paymentMethod, payment.transactionId, 'completed']
    );

    await client.query('COMMIT');

    const balanceResult = await pool.query('SELECT tc_balance FROM users WHERE id = $1', [userId]);

    return {
      success: true,
      message: 'Top-up successful',
      data: {
        tc_amount: tcAmount,
        xaf_amount: xafAmount,
        new_balance: parseFloat(balanceResult.rows[0].tc_balance),
        transaction_id: payment.transactionId,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Withdrawal: debit TC, disburse fiat
 * @param {object} params - { userId, tcAmount, destination }
 * destination: { method, phone?, accountDetails?, cardDetails? }
 */
const withdraw = async ({ userId, tcAmount, destination }) => {
  // Validate minimum
  if (tcAmount < 0.01) {
    return {
      success: false,
      message: 'Minimum withdrawal amount is 0.01 TC',
      code: 'AMOUNT_TOO_SMALL',
    };
  }

  // Check user verification status
  const userResult = await pool.query('SELECT profile_complete FROM users WHERE id = $1', [userId]);
  const isVerified = userResult.rows[0]?.profile_complete || false;

  // Check limits
  const limitCheck = await checkLimits({ userId, tcAmount, isVerified });
  if (!limitCheck.allowed) {
    return {
      success: false,
      message: limitCheck.reason,
      code: 'LIMIT_EXCEEDED',
      limitType: limitCheck.limitType,
      currentTotal: limitCheck.currentTotal,
      limit: limitCheck.limit,
      resetsAt: limitCheck.resetsAt,
    };
  }

  const xafAmount = tcAmount * TC_TO_XAF;

  // #69: Check for pending contributions in active groups
  // If user has received a payout, they must not empty their wallet
  const pendingContribRes = await pool.query(
    `SELECT g.name, g.contribution_amount, p.status as payout_status
     FROM members m
     JOIN groups g ON m.group_id = g.id
     LEFT JOIN payouts p ON p.group_id = g.id AND p.user_id = m.user_id AND p.status = 'completed'
     WHERE m.user_id = $1
       AND m.status = 'approved'
       AND g.status = 'active'
       AND p.id IS NOT NULL`,
    [userId]
  );

  if (pendingContribRes.rows.length > 0) {
    // User has received a payout — ensure they keep enough for their contribution
    const totalReserved = pendingContribRes.rows.reduce((sum, r) => sum + Number(r.contribution_amount), 0);
    const reservedTC    = totalReserved / TC_TO_XAF;
    const userBalance   = await pool.query('SELECT tc_balance FROM users WHERE id = $1', [userId]);
    const currentBal    = parseFloat(userBalance.rows[0].tc_balance);
    if (currentBal - tcAmount < reservedTC) {
      return {
        success: false,
        message: `You must keep at least ${reservedTC.toFixed(4)} TC reserved for pending group contributions after receiving a payout.`,
        code: 'RESERVED_BALANCE',
      };
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock and check balance
    const balanceResult = await client.query(
      'SELECT tc_balance FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );
    const currentBalance = parseFloat(balanceResult.rows[0].tc_balance);

    if (currentBalance < tcAmount) {
      await client.query('ROLLBACK');
      return {
        success: false,
        message: 'Insufficient balance',
        code: 'INSUFFICIENT_BALANCE',
      };
    }

    // Deduct balance
    await client.query(
      'UPDATE users SET tc_balance = tc_balance - $1 WHERE id = $2',
      [tcAmount, userId]
    );

    // Try MeSomb disbursement first; fall back to manual queue if not configured or fails
    let disbursementStatus = 'pending';
    let disbursementNote   = 'Will be processed within 24 hours.';

    if (destination.phone && (destination.method === 'mtn_momo' || destination.method === 'orange_money')) {
      try {
        const { disburse, normalizeStatus } = require('./paymentService');
        const disbResult = await disburse({
          amount:     xafAmount,
          phone:      destination.phone,
          service:    destination.method,
          externalId: `withdraw-${userId}-${Date.now()}`,
        });
        if (disbResult.success && normalizeStatus(disbResult.status) === 'SUCCESSFUL') {
          disbursementStatus = 'completed';
          disbursementNote   = `${xafAmount.toLocaleString()} XAF sent to ${destination.phone}.`;
        }
      } catch (disbErr) {
        // Log and fall back to manual queue — TC already deducted
        const logger = require('../utils/logger');
        logger.warn(`[Withdraw] MeSomb disbursement failed, queued for manual: ${disbErr.message}`);
      }
    }

    // Insert withdrawal transaction
    await client.query(
      `INSERT INTO wallet_transactions 
       (user_id, type, tc_amount, xaf_amount, payment_method, status)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, 'withdrawal', tcAmount, xafAmount, destination.method, disbursementStatus]
    );

    await client.query('COMMIT');

    const newBalanceResult = await pool.query('SELECT tc_balance FROM users WHERE id = $1', [userId]);

    return {
      success: true,
      message: disbursementStatus === 'completed'
        ? `${xafAmount.toLocaleString()} XAF sent to ${destination.phone}.`
        : 'Withdrawal request submitted. It will be processed within 24 hours.',
      data: {
        tc_amount:   tcAmount,
        xaf_amount:  xafAmount,
        new_balance: parseFloat(newBalanceResult.rows[0].tc_balance),
        status:      disbursementStatus,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Contribution via wallet (called by contributionController)
 * @param {object} params - { userId, groupId, cycleNumber, tcAmount }
 */
const payContribution = async ({ userId, groupId, cycleNumber, tcAmount }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock and check balance
    const balanceResult = await client.query(
      'SELECT tc_balance FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );
    const currentBalance = parseFloat(balanceResult.rows[0].tc_balance);

    if (currentBalance < tcAmount) {
      await client.query('ROLLBACK');
      return {
        success: false,
        message: 'Insufficient TC balance',
        code: 'INSUFFICIENT_BALANCE',
      };
    }

    // Deduct balance
    await client.query(
      'UPDATE users SET tc_balance = tc_balance - $1 WHERE id = $2',
      [tcAmount, userId]
    );

    // Insert transaction
    await client.query(
      `INSERT INTO wallet_transactions 
       (user_id, type, tc_amount, xaf_amount, fee_tc, payment_method, group_id, cycle_number, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [userId, 'contribution', tcAmount, tcAmount * TC_TO_XAF, 0, 'tc_wallet', groupId, cycleNumber, 'completed']
    );

    await client.query('COMMIT');

    const newBalanceResult = await pool.query('SELECT tc_balance FROM users WHERE id = $1', [userId]);

    return {
      success: true,
      message: 'Contribution paid from wallet',
      data: {
        tc_amount: tcAmount,
        new_balance: parseFloat(newBalanceResult.rows[0].tc_balance),
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Credit payout into wallet (called by payoutQueueService)
 * @param {object} params - { userId, groupId, payoutId, xafAmount }
 */
const creditPayout = async ({ userId, groupId, payoutId, xafAmount }) => {
  const tcAmount = xafAmount / TC_TO_XAF;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      'UPDATE users SET tc_balance = tc_balance + $1 WHERE id = $2',
      [tcAmount, userId]
    );

    await client.query(
      `INSERT INTO wallet_transactions 
       (user_id, type, tc_amount, xaf_amount, fee_tc, payment_method, group_id, payout_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [userId, 'payout', tcAmount, xafAmount, 0, 'tc_wallet', groupId, payoutId, 'completed']
    );

    await client.query('COMMIT');

    // Send notification
    await sendNotificationToUser({
      userId,
      title: 'Payout Received',
      message: `You received ${tcAmount.toFixed(2)} TC (${xafAmount.toFixed(0)} XAF) from your group payout`,
      type: 'payout',
      groupId,
    });

    return {
      success: true,
      tc_amount: tcAmount,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Check if two users qualify for the free-transfer fee waiver.
 * Requirements:
 *  - Share at least one active group
 *  - That group has been active for at least 30 days (prevents abuse)
 *  - The group has at least 3 approved members (prevents fake 2-person groups)
 */
const checkFeeWaiver = async (senderId, recipientId) => {
  const result = await pool.query(
    `SELECT COUNT(*) as count
     FROM members m1
     JOIN members m2 ON m1.group_id = m2.group_id
     JOIN groups g ON m1.group_id = g.id
     WHERE m1.user_id = $1
       AND m2.user_id = $2
       AND m1.status = 'approved'
       AND m2.status = 'approved'
       AND g.status = 'active'
       AND g.updated_at <= NOW() - INTERVAL '30 days'
       AND (
         SELECT COUNT(*) FROM members
         WHERE group_id = g.id AND status = 'approved'
       ) >= 3`,
    [senderId, recipientId]
  );
  return parseInt(result.rows[0].count) > 0;
};
const getTransferPreview = async ({ senderId, recipientIdentifier, tcAmount }) => {
  // Resolve recipient
  const recipient = await resolveRecipient(recipientIdentifier);
  if (!recipient) {
    return {
      success: false,
      message: 'Recipient not found',
      code: 'RECIPIENT_NOT_FOUND',
    };
  }

  // Check if sender and recipient qualify for fee waiver
  // (shared active group, 30+ days old, 3+ members)
  const hasQualifiedGroup = await checkFeeWaiver(senderId, recipient.id);

  // Calculate fee
  const fee = hasQualifiedGroup ? 0 : Math.ceil(tcAmount * 0.005 * 100) / 100;
  const totalDeducted = tcAmount + fee;

  // Get fiat equivalents
  const amountFiat = await exchangeRateService.convertTC(tcAmount);
  const feeFiat = await exchangeRateService.convertTC(fee);
  const totalFiat = await exchangeRateService.convertTC(totalDeducted);

  return {
    success: true,
    data: {
      recipient_name:   recipient.name,
      recipient_id:     recipient.id,
      tc_amount:        tcAmount,
      fee_tc:           fee,
      total_tc:         totalDeducted,
      amount_fiat:      amountFiat,
      fee_fiat:         feeFiat,
      total_fiat:       totalFiat,
      has_shared_group: hasQualifiedGroup,
      fee_note: hasQualifiedGroup
        ? 'Free transfer — qualified group members (30+ days, 3+ members)'
        : '0.5% transfer fee applies',
    },
  };
};

/**
 * Peer-to-peer transfer
 * @param {object} params - { senderId, recipientIdentifier, tcAmount }
 */
const transfer = async ({ senderId, recipientIdentifier, tcAmount }) => {
  // Resolve recipient
  const recipient = await resolveRecipient(recipientIdentifier);
  if (!recipient) {
    return {
      success: false,
      message: 'Recipient not found',
      code: 'RECIPIENT_NOT_FOUND',
    };
  }

  // Check sender verification
  const senderResult = await pool.query('SELECT profile_complete, name FROM users WHERE id = $1', [senderId]);
  const isVerified = senderResult.rows[0]?.profile_complete || false;
  const senderName = senderResult.rows[0]?.name || 'Unknown';

  // Check limits
  const limitCheck = await checkLimits({ userId: senderId, tcAmount, isVerified });
  if (!limitCheck.allowed) {
    return {
      success: false,
      message: limitCheck.reason,
      code: 'LIMIT_EXCEEDED',
      limitType: limitCheck.limitType,
      currentTotal: limitCheck.currentTotal,
      limit: limitCheck.limit,
      resetsAt: limitCheck.resetsAt,
    };
  }

  // Check if sender and recipient qualify for fee waiver
  const hasQualifiedGroup = await checkFeeWaiver(senderId, recipient.id);

  const fee = hasQualifiedGroup ? 0 : Math.ceil(tcAmount * 0.005 * 100) / 100;
  const totalDeducted = tcAmount + fee;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock sender balance
    const senderBalanceResult = await client.query(
      'SELECT tc_balance FROM users WHERE id = $1 FOR UPDATE',
      [senderId]
    );
    const senderBalance = parseFloat(senderBalanceResult.rows[0].tc_balance);

    if (senderBalance < totalDeducted) {
      await client.query('ROLLBACK');
      return {
        success: false,
        message: 'Insufficient balance to cover transfer and fee',
        code: 'INSUFFICIENT_BALANCE',
      };
    }

    // Lock recipient balance
    await client.query(
      'SELECT tc_balance FROM users WHERE id = $1 FOR UPDATE',
      [recipient.id]
    );

    // Deduct from sender
    await client.query(
      'UPDATE users SET tc_balance = tc_balance - $1 WHERE id = $2',
      [totalDeducted, senderId]
    );

    // Credit recipient
    await client.query(
      'UPDATE users SET tc_balance = tc_balance + $1 WHERE id = $2',
      [tcAmount, recipient.id]
    );

    // Insert sender transaction
    await client.query(
      `INSERT INTO wallet_transactions 
       (user_id, type, tc_amount, xaf_amount, fee_tc, counterparty_user_id, counterparty_name, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [senderId, 'transfer_out', tcAmount, tcAmount * TC_TO_XAF, fee, recipient.id, recipient.name, 'completed']
    );

    // Insert recipient transaction
    await client.query(
      `INSERT INTO wallet_transactions 
       (user_id, type, tc_amount, xaf_amount, fee_tc, counterparty_user_id, counterparty_name, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [recipient.id, 'transfer_in', tcAmount, tcAmount * TC_TO_XAF, 0, senderId, senderName, 'completed']
    );

    await client.query('COMMIT');

    // Send notification to recipient
    await sendNotificationToUser({
      userId: recipient.id,
      title: 'Transfer Received',
      message: `${senderName} sent you ${tcAmount.toFixed(2)} TC`,
      type: 'transfer',
    });

    return {
      success: true,
      message: 'Transfer successful',
      data: {
        tc_amount: tcAmount,
        fee_tc: fee,
        total_deducted: totalDeducted,
        recipient_name: recipient.name,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Get transaction history (paginated)
 * @param {object} params - { userId, type?, limit, offset }
 */
const getTransactions = async ({ userId, type, limit = 50, offset = 0 }) => {
  let query = `
    SELECT id, type, tc_amount, xaf_amount, fee_tc, payment_method, 
           counterparty_name, group_id, status, created_at
    FROM wallet_transactions
    WHERE user_id = $1
  `;
  const params = [userId];

  if (type) {
    query += ` AND type = $${params.length + 1}`;
    params.push(type);
  }

  query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  params.push(Math.min(limit, 50), offset);

  const result = await pool.query(query, params);

  // Get total count
  let countQuery = 'SELECT COUNT(*) as total FROM wallet_transactions WHERE user_id = $1';
  const countParams = [userId];
  if (type) {
    countQuery += ' AND type = $2';
    countParams.push(type);
  }
  const countResult = await pool.query(countQuery, countParams);

  return {
    success: true,
    data: {
      transactions: result.rows,
      total: parseInt(countResult.rows[0].total),
      limit,
      offset,
    },
  };
};

/**
 * Resolve recipient by phone or wallet_code
 * Normalizes phone numbers to handle +237XXXXXXX, 237XXXXXXX, and XXXXXXXXX formats
 */
const resolveRecipient = async (identifier) => {
  const trimmed = (identifier || '').trim();

  // Try wallet code first (format: VIA-XXXXX)
  if (trimmed.toUpperCase().startsWith('VIA-')) {
    const result = await pool.query(
      'SELECT id, name FROM users WHERE wallet_code = $1 AND is_active = true',
      [trimmed.toUpperCase()]
    );
    if (result.rows[0]) return result.rows[0];
  }

  // Try exact phone match
  let result = await pool.query(
    'SELECT id, name FROM users WHERE phone = $1 AND is_active = true',
    [trimmed]
  );
  if (result.rows[0]) return result.rows[0];

  // Normalize and try variants
  const digits = trimmed.replace(/\D/g, '');
  const variants = new Set([
    trimmed,
    `+${digits}`,
    digits,
    digits.startsWith('237') ? `+${digits}` : `+237${digits}`,
    digits.startsWith('237') ? digits.slice(3) : digits,
  ]);

  for (const v of variants) {
    if (v === trimmed) continue; // already tried
    result = await pool.query(
      'SELECT id, name FROM users WHERE phone = $1 AND is_active = true',
      [v]
    );
    if (result.rows[0]) return result.rows[0];
  }

  return null;
};

/**
 * Credit a member's wallet with their share of a penalty pool distribution.
 */
const creditPenaltyShare = async ({ userId, groupId, xafAmount }) => {
  const tcAmount = xafAmount / TC_TO_XAF;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'UPDATE users SET tc_balance = tc_balance + $1 WHERE id = $2',
      [tcAmount, userId]
    );
    await client.query(
      `INSERT INTO wallet_transactions
       (user_id, type, tc_amount, xaf_amount, fee_tc, payment_method, group_id, status)
       VALUES ($1, 'payout', $2, $3, 0, 'tc_wallet', $4, 'completed')`,
      [userId, tcAmount, xafAmount, groupId]
    );
    await client.query('COMMIT');
    return { success: true };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

module.exports = {
  initWallet,
  getWallet,
  activateWalletCode,
  checkLimits,
  topUp,
  withdraw,
  payContribution,
  creditPayout,
  creditPenaltyShare,
  getTransferPreview,
  transfer,
  getTransactions,
};
