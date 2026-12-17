/**
 * MeSomb Payment Service
 *
 * Replaces Fapshi with MeSomb for lower fees and built-in disbursement.
 *
 * MeSomb uses a direct STK-push model — no hosted payment page.
 * The user receives a prompt on their MTN/Orange MoMo app to approve.
 *
 * Required env vars (set in Railway):
 *   MESOMB_APP_KEY      — from MeSomb dashboard (Application key)
 *   MESOMB_ACCESS_KEY   — API access key
 *   MESOMB_SECRET_KEY   — API secret key
 *
 * Register at: https://mesomb.hachther.com
 *
 * API reference: https://docs.mesomb.com
 */

const crypto  = require('crypto');
const logger  = require('../utils/logger');

const MESOMB_HOST       = 'https://mesomb.hachther.com';
const MESOMB_API_VER    = 'v1.1';
const MESOMB_APP_KEY    = process.env.MESOMB_APP_KEY;
const MESOMB_ACCESS_KEY = process.env.MESOMB_ACCESS_KEY;
const MESOMB_SECRET_KEY = process.env.MESOMB_SECRET_KEY;

// Map our internal service names to MeSomb service codes
const SERVICE_MAP = {
  mtn_momo:     'MTN',
  orange_money: 'ORANGE',
  MTN:          'MTN',
  ORANGE:       'ORANGE',
};

// ── HMAC Signature ──────────────────────────────────────────────────────────

/**
 * Generate MeSomb HMAC-SHA256 Authorization header.
 * MeSomb signs: method + '\n' + url_path + '\n' + date + '\n' + nonce
 */
const buildAuthHeader = ({ method, path, date, nonce, body = '' }) => {
  if (!MESOMB_ACCESS_KEY || !MESOMB_SECRET_KEY) return null;

  const bodyHash   = crypto.createHash('sha256').update(body).digest('hex');
  const stringToSign = [
    method.toUpperCase(),
    path,
    date,
    nonce,
    bodyHash,
  ].join('\n');

  const signature = crypto
    .createHmac('sha256', MESOMB_SECRET_KEY)
    .update(stringToSign)
    .digest('hex');

  return `HMAC-SHA256 AccessKey=${MESOMB_ACCESS_KEY}, SignedHeaders=host;x-date;x-nonce, Signature=${signature}`;
};

/**
 * Core request helper — builds the signed request to MeSomb.
 */
const mesombRequest = async ({ method, path, body = null }) => {
  if (!MESOMB_APP_KEY || !MESOMB_ACCESS_KEY || !MESOMB_SECRET_KEY) {
    throw new Error('MeSomb credentials not configured. Set MESOMB_APP_KEY, MESOMB_ACCESS_KEY, MESOMB_SECRET_KEY in Railway.');
  }

  const date       = new Date().toUTCString();
  const nonce      = crypto.randomBytes(8).toString('hex');
  const bodyStr    = body ? JSON.stringify(body) : '';
  const authHeader = buildAuthHeader({ method, path, date, nonce, body: bodyStr });

  const url = `${MESOMB_HOST}${path}`;

  const headers = {
    'Content-Type':  'application/json',
    'X-MeSomb-Application': MESOMB_APP_KEY,
    'X-Date':        date,
    'X-Nonce':       nonce,
    ...(authHeader ? { 'Authorization': authHeader } : {}),
  };

  logger.info(`[MeSomb] ${method} ${url}`);

  const response = await fetch(url, {
    method,
    headers,
    ...(bodyStr ? { body: bodyStr } : {}),
    signal: AbortSignal.timeout(30000),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    logger.error(`[MeSomb] ${method} ${url} → ${response.status}: ${JSON.stringify(data)}`);
    throw new Error(data.detail || data.message || `MeSomb error ${response.status}`);
  }

  return data;
};

// ── Collection (Deposit / Contribution) ─────────────────────────────────────

/**
 * Collect money from a user's MoMo account.
 * This sends an STK push to the user's phone — they approve on their MoMo app.
 *
 * @param {object} opts
 * @param {number}  opts.amount      - Amount in XAF
 * @param {string}  opts.phone       - User's phone number e.g. "+237670000000"
 * @param {string}  opts.service     - 'mtn_momo' | 'orange_money'
 * @param {string}  opts.externalId  - Your unique reference for this transaction
 * @param {string}  [opts.message]   - Description shown to user
 * @returns {{ transId, status, message }}
 */
const collect = async ({ amount, phone, service, externalId, message }) => {
  const mesombService = SERVICE_MAP[service];
  if (!mesombService) {
    throw new Error(`Unsupported service: ${service}. Use mtn_momo or orange_money.`);
  }

  // Normalize phone — MeSomb expects local format without country code for Cameroon
  const normalizedPhone = normalizePhone(phone);

  const path = `/en/api/${MESOMB_API_VER}/payment/collect/`;
  const body = {
    amount:    Math.round(amount),
    service:   mesombService,
    payer:     normalizedPhone,
    nonce:     externalId || crypto.randomBytes(8).toString('hex'),
    country:   'CM',
    currency:  'XAF',
    message:   message || 'Via payment',
    redirect:  false,
  };

  logger.info(`[MeSomb] Collect ${amount} XAF from ${normalizedPhone} via ${mesombService}`);

  const data = await mesombRequest({ method: 'POST', path, body });

  // MeSomb returns { success, transaction: { pk, status, amount, ... } }
  const tx = data.transaction || data;

  logger.info(`[MeSomb] Collect response: status=${tx.status} pk=${tx.pk || tx.id}`);

  return {
    transId:  tx.pk || tx.id || externalId,
    status:   tx.status,  // 'SUCCESS', 'FAILED', 'PENDING'
    message:  tx.message || data.message || '',
    success:  data.success !== false && tx.status === 'SUCCESS',
  };
};

/**
 * Check the status of a collect transaction.
 * @param {string} transId - The pk/id returned by collect()
 * @returns {{ status, amount, service, payer }}
 */
const getTransactionStatus = async (transId) => {
  const path = `/en/api/${MESOMB_API_VER}/payment/transaction/${transId}/`;
  const data = await mesombRequest({ method: 'GET', path });
  return {
    transId:  data.pk || transId,
    status:   data.status,   // 'SUCCESS', 'FAILED', 'PENDING'
    amount:   data.amount,
    service:  data.service,
    payer:    data.payer,
  };
};

// ── Disbursement (Withdrawal) ─────────────────────────────────────────────

/**
 * Send money to a user's MoMo account (withdrawal disbursement).
 * This requires disbursement to be enabled on your MeSomb account.
 *
 * @param {object} opts
 * @param {number}  opts.amount   - Amount in XAF
 * @param {string}  opts.phone    - Recipient phone number
 * @param {string}  opts.service  - 'mtn_momo' | 'orange_money'
 * @param {string}  opts.externalId - Your unique reference
 * @returns {{ transId, status, success }}
 */
const disburse = async ({ amount, phone, service, externalId }) => {
  const mesombService = SERVICE_MAP[service];
  if (!mesombService) {
    throw new Error(`Unsupported service: ${service}.`);
  }

  const normalizedPhone = normalizePhone(phone);
  const path = `/en/api/${MESOMB_API_VER}/payment/deposit/`;
  const body = {
    amount:   Math.round(amount),
    service:  mesombService,
    receiver: normalizedPhone,
    nonce:    externalId || crypto.randomBytes(8).toString('hex'),
    country:  'CM',
    currency: 'XAF',
  };

  logger.info(`[MeSomb] Disburse ${amount} XAF to ${normalizedPhone} via ${mesombService}`);

  const data = await mesombRequest({ method: 'POST', path, body });
  const tx   = data.transaction || data;

  logger.info(`[MeSomb] Disburse response: status=${tx.status} pk=${tx.pk || tx.id}`);

  return {
    transId: tx.pk || tx.id || externalId,
    status:  tx.status,
    success: data.success !== false && tx.status === 'SUCCESS',
  };
};

// ── Webhook verification ──────────────────────────────────────────────────

/**
 * Verify that a webhook came from MeSomb by checking the HMAC signature.
 * MeSomb signs webhooks with the same HMAC-SHA256 scheme.
 *
 * @param {object} headers - Request headers
 * @param {string} rawBody - Raw request body string
 * @returns {boolean}
 */
const verifyWebhook = (headers, rawBody) => {
  if (!MESOMB_SECRET_KEY) return true; // Skip verification if not configured

  try {
    const receivedSignature = headers['x-mesomb-signature'] || headers['authorization'] || '';
    const date  = headers['x-date'] || '';
    const nonce = headers['x-nonce'] || '';

    // Recompute expected signature
    const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const stringToSign = ['POST', '', date, nonce, bodyHash].join('\n');
    const expected = crypto
      .createHmac('sha256', MESOMB_SECRET_KEY)
      .update(stringToSign)
      .digest('hex');

    return receivedSignature.includes(expected);
  } catch (err) {
    logger.warn(`[MeSomb] Webhook verification error: ${err.message}`);
    return false;
  }
};

// ── Status normalizer ─────────────────────────────────────────────────────

/**
 * Normalize MeSomb status to our internal status format.
 * MeSomb: 'SUCCESS' | 'FAILED' | 'PENDING'
 * Our format: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'EXPIRED'
 */
const normalizeStatus = (mesombStatus) => {
  const map = {
    SUCCESS:  'SUCCESSFUL',
    FAILED:   'FAILED',
    PENDING:  'PENDING',
    REJECTED: 'FAILED',
    TIMEOUT:  'EXPIRED',
  };
  return map[mesombStatus?.toUpperCase()] || mesombStatus;
};

// ── Phone normalization ───────────────────────────────────────────────────

/**
 * MeSomb expects local phone numbers for Cameroon (without +237).
 * e.g. +237670000000 → 670000000
 */
const normalizePhone = (phone) => {
  const digits = (phone || '').replace(/\D/g, '');
  // Remove country code 237 if present
  if (digits.startsWith('237') && digits.length === 12) {
    return digits.slice(3); // → 9 digits
  }
  return digits;
};

// ── Health check ─────────────────────────────────────────────────────────

/**
 * Verify MeSomb credentials are configured and the service is reachable.
 */
const checkHealth = async () => {
  if (!MESOMB_APP_KEY || !MESOMB_ACCESS_KEY || !MESOMB_SECRET_KEY) {
    return { healthy: false, reason: 'MeSomb credentials not configured' };
  }
  try {
    const path = `/en/api/${MESOMB_API_VER}/payment/status/`;
    await mesombRequest({ method: 'GET', path });
    return { healthy: true };
  } catch (err) {
    return { healthy: false, reason: err.message };
  }
};

module.exports = {
  collect,
  getTransactionStatus,
  disburse,
  verifyWebhook,
  normalizeStatus,
  normalizePhone,
  checkHealth,
};
