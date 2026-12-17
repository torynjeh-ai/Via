const { body, query: queryValidator, validationResult } = require('express-validator');
const { validate } = require('../middleware/validate');
const walletService = require('../services/walletService');
const { collect, getTransactionStatus, disburse, normalizeStatus } = require('../services/paymentService');
const { recalculateTrustScore } = require('../services/trustScoreService');
const { pool } = require('../config/database');
const logger = require('../utils/logger');

const TC_TO_XAF = 10000;
const VALID_PAYMENT_METHODS = ['mtn_momo', 'orange_money'];
const VALID_TX_TYPES = ['top_up', 'withdrawal', 'contribution', 'payout', 'transfer_in', 'transfer_out'];

/**
 * GET /wallet
 * Returns wallet info: tc_balance, wallet_code, preferred_currency
 */
const getWallet = async (req, res, next) => {
  try {
    const wallet = await walletService.getWallet(req.user.id);
    res.json({ success: true, data: wallet });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /wallet/topup
 * Sends an STK push to the user's MoMo phone via MeSomb.
 * User approves on their phone. Frontend polls GET /wallet/payment-status/:transId.
 */
const topUp = [
  body('xaf_amount')
    .isInt({ min: 100 })
    .withMessage('xaf_amount must be an integer of at least 100'),
  body('payment_method')
    .isIn(VALID_PAYMENT_METHODS)
    .withMessage(`payment_method must be one of: ${VALID_PAYMENT_METHODS.join(', ')}`),
  body('phone')
    .notEmpty()
    .withMessage('phone number is required for MoMo payment'),
  validate,
  async (req, res, next) => {
    try {
      const { xaf_amount, payment_method, phone } = req.body;
      const externalId = `topup-${req.user.id}-${Date.now()}`;

      // Send STK push via MeSomb
      const result = await collect({
        amount:     xaf_amount,
        phone,
        service:    payment_method,
        externalId,
        message:    'Via wallet deposit',
      });

      // Save pending transaction
      const existing = await pool.query(
        `SELECT id FROM wallet_transactions WHERE external_tx_id = $1`,
        [externalId]
      );
      if (!existing.rows[0]) {
        await pool.query(
          `INSERT INTO wallet_transactions
           (user_id, type, tc_amount, xaf_amount, payment_method, external_tx_id, status)
           VALUES ($1, 'top_up', $2, $3, $4, $5, 'pending')`,
          [req.user.id, xaf_amount / TC_TO_XAF, xaf_amount, payment_method, externalId]
        );
      }

      // If MeSomb returned immediate SUCCESS (some accounts), credit now
      if (result.success && normalizeStatus(result.status) === 'SUCCESSFUL') {
        await _creditTopup({ transId: externalId, userId: req.user.id, xafAmount: xaf_amount });
        const bal = await pool.query('SELECT tc_balance FROM users WHERE id = $1', [req.user.id]);
        return res.json({
          success: true,
          message: 'Deposit successful!',
          data: {
            transId:     externalId,
            status:      'SUCCESSFUL',
            tc_amount:   xaf_amount / TC_TO_XAF,
            new_balance: parseFloat(bal.rows[0].tc_balance),
          },
        });
      }

      // Pending — user needs to approve on phone
      res.json({
        success: true,
        message: 'Please approve the payment prompt on your phone.',
        data: {
          transId:    result.transId || externalId,
          status:     'PENDING',
          xaf_amount,
          tc_amount:  xaf_amount / TC_TO_XAF,
        },
      });
    } catch (error) {
      logger.error(`[TopUp] Error: ${error.message}`);
      return res.status(400).json({ success: false, message: error.message || 'Payment initiation failed' });
    }
  },
];

/**
 * GET /wallet/payment-status/:transId
 * Polls MeSomb for payment status and credits wallet if SUCCESSFUL.
 */
const getPaymentStatus = async (req, res, next) => {
  try {
    const { transId } = req.params;

    // Find the pending transaction
    const txResult = await pool.query(
      `SELECT * FROM wallet_transactions WHERE external_tx_id = $1 AND user_id = $2`,
      [transId, req.user.id]
    );
    const tx = txResult.rows[0];
    if (!tx) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }

    // Already completed
    if (tx.status === 'completed') {
      const bal = await pool.query('SELECT tc_balance FROM users WHERE id = $1', [req.user.id]);
      return res.json({
        success: true,
        data: {
          status:      'SUCCESSFUL',
          tc_amount:   parseFloat(tx.tc_amount),
          xaf_amount:  parseFloat(tx.xaf_amount),
          new_balance: parseFloat(bal.rows[0].tc_balance),
        },
      });
    }

    // Poll MeSomb for status
    const mesombTx = await getTransactionStatus(transId).catch(() => null);
    const rawStatus = mesombTx?.status || 'PENDING';
    const status = normalizeStatus(rawStatus);

    if (status === 'SUCCESSFUL' && tx.status !== 'completed') {
      const newBalance = await _creditTopup({ transId, userId: req.user.id, xafAmount: parseFloat(tx.xaf_amount) });
      return res.json({
        success: true,
        data: {
          status:      'SUCCESSFUL',
          tc_amount:   parseFloat(tx.tc_amount),
          xaf_amount:  parseFloat(tx.xaf_amount),
          new_balance: newBalance,
        },
      });
    }

    if (status === 'FAILED' || status === 'EXPIRED') {
      await pool.query(
        `UPDATE wallet_transactions SET status = 'failed' WHERE external_tx_id = $1`,
        [transId]
      );
    }

    return res.json({ success: true, data: { status } });
  } catch (error) {
    next(error);
  }
};

/**
 * Internal helper: credit TC wallet for a completed topup.
 * Uses SELECT FOR UPDATE to prevent double-credit race conditions.
 * @returns {number} new_balance
 */
const _creditTopup = async ({ transId, userId, xafAmount }) => {
  const tcAmount = xafAmount / TC_TO_XAF;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lockRes = await client.query(
      `SELECT id, status FROM wallet_transactions WHERE external_tx_id = $1 FOR UPDATE`,
      [transId]
    );
    if (lockRes.rows[0]?.status === 'completed') {
      await client.query('ROLLBACK');
    } else {
      await client.query(
        'UPDATE users SET tc_balance = tc_balance + $1 WHERE id = $2',
        [tcAmount, userId]
      );
      await client.query(
        `UPDATE wallet_transactions SET status = 'completed' WHERE external_tx_id = $1`,
        [transId]
      );
      await client.query('COMMIT');
      recalculateTrustScore(userId).catch(() => {});
    }
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  const bal = await pool.query('SELECT tc_balance FROM users WHERE id = $1', [userId]);
  return parseFloat(bal.rows[0].tc_balance);
};

/**
 * POST /wallet/withdraw
 */
const withdraw = [
  body('tc_amount')
    .isFloat({ min: 0.01 })
    .withMessage('tc_amount must be at least 0.01'),
  body('destination').isObject().withMessage('destination must be an object'),
  body('destination.method')
    .isIn(VALID_PAYMENT_METHODS)
    .withMessage(`destination.method must be one of: ${VALID_PAYMENT_METHODS.join(', ')}`),
  validate,
  async (req, res, next) => {
    try {
      const { tc_amount, destination } = req.body;
      const result = await walletService.withdraw({
        userId: req.user.id,
        tcAmount: parseFloat(tc_amount),
        destination,
      });

      if (!result.success) {
        const status = result.code === 'DISBURSEMENT_FAILED' ? 500 : 400;
        return res.status(status).json(result);
      }

      res.json(result);
    } catch (error) {
      next(error);
    }
  },
];

/**
 * POST /wallet/transfer
 */
const transfer = [
  body('recipient_identifier')
    .trim()
    .notEmpty()
    .withMessage('recipient_identifier is required'),
  body('tc_amount')
    .isFloat({ min: 0.01 })
    .withMessage('tc_amount must be greater than 0'),
  validate,
  async (req, res, next) => {
    try {
      const { recipient_identifier, tc_amount } = req.body;
      const result = await walletService.transfer({
        senderId: req.user.id,
        recipientIdentifier: recipient_identifier,
        tcAmount: parseFloat(tc_amount),
      });

      if (!result.success) {
        const status = result.code === 'RECIPIENT_NOT_FOUND' ? 404 : 400;
        return res.status(status).json(result);
      }

      res.json(result);
    } catch (error) {
      next(error);
    }
  },
];

/**
 * GET /wallet/transfer/preview
 */
const getTransferPreview = [
  queryValidator('recipient_identifier')
    .trim()
    .notEmpty()
    .withMessage('recipient_identifier is required'),
  queryValidator('tc_amount')
    .isFloat({ min: 0.01 })
    .withMessage('tc_amount must be greater than 0'),
  validate,
  async (req, res, next) => {
    try {
      const { recipient_identifier, tc_amount } = req.query;
      const result = await walletService.getTransferPreview({
        senderId: req.user.id,
        recipientIdentifier: recipient_identifier,
        tcAmount: parseFloat(tc_amount),
      });

      if (!result.success) {
        const status = result.code === 'RECIPIENT_NOT_FOUND' ? 404 : 400;
        return res.status(status).json(result);
      }

      res.json(result);
    } catch (error) {
      next(error);
    }
  },
];

/**
 * GET /wallet/transactions
 */
const getTransactions = [
  queryValidator('type')
    .optional()
    .isIn(VALID_TX_TYPES)
    .withMessage(`type must be one of: ${VALID_TX_TYPES.join(', ')}`),
  queryValidator('limit')
    .optional()
    .isInt({ min: 1, max: 50 })
    .withMessage('limit must be between 1 and 50'),
  queryValidator('offset')
    .optional()
    .isInt({ min: 0 })
    .withMessage('offset must be a non-negative integer'),
  validate,
  async (req, res, next) => {
    try {
      const { type, limit = 50, offset = 0 } = req.query;
      const result = await walletService.getTransactions({
        userId: req.user.id,
        type,
        limit: parseInt(limit),
        offset: parseInt(offset),
      });

      res.json(result);
    } catch (error) {
      next(error);
    }
  },
];

module.exports = { getWallet, topUp, withdraw, transfer, getTransferPreview, getTransactions, getPaymentStatus };
