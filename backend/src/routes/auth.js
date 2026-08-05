const { Router } = require('express');
const { register, verifyOtp, login, forgotPassword, resetPassword } = require('../controllers/authController');
const { authLimiter, otpLimiter } = require('../middleware/rateLimiter');

const router = Router();

router.post('/register',        authLimiter, register);
router.post('/verify-otp',      otpLimiter,  verifyOtp);
router.post('/login',           authLimiter, login);
router.post('/forgot-password', otpLimiter,  forgotPassword);
router.post('/reset-password',  otpLimiter,  resetPassword);

module.exports = router;
