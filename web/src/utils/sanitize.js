/**
 * Sanitize user-submitted text to prevent XSS.
 * Strips HTML tags and dangerous characters.
 * Use on any user input that gets rendered as text.
 */
export const sanitize = (str) => {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;')
    .trim();
};

/**
 * Sanitize for plain display (strips HTML tags entirely).
 * Use when you want clean text, not HTML entities.
 */
export const stripHtml = (str) => {
  if (!str || typeof str !== 'string') return '';
  return str.replace(/<[^>]*>/g, '').trim();
};
