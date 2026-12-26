// File: server/routes/auth.route.js
import express from 'express';
import rateLimit from 'express-rate-limit';
import { register, login, logout, refreshSession } from '../controllers/auth.controller.js';
import { passwordResetController } from '../controllers/passwordReset.controller.js';
import { otpController } from '../controllers/otp.controller.js';

const router = express.Router();

const isTestEnv = () => process.env.NODE_ENV === 'test';

// Rate limiter for password reset endpoints (uses Express trust-proxy req.ip)
const passwordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  message: {
    status: 'error',
    message: 'Quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau 1 giờ.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isTestEnv,
});

// Dedicated rate limiter for OTP send/verify to prevent email bombing & brute-force
const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  message: {
    status: 'error',
    message: 'Quá nhiều yêu cầu OTP. Vui lòng thử lại sau 15 phút.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isTestEnv,
});

router.post('/register', register);
router.post('/login', login);
router.post('/refresh', refreshSession);
router.post('/logout', logout);

// OTP Routes
router.post('/send-otp', otpLimiter, otpController.sendOTP);
router.post('/verify-otp', otpLimiter, otpController.verifyOTP);

// Password Reset Routes
router.post('/forgot-password', passwordResetLimiter, passwordResetController.forgotPassword);
router.post('/reset-password', passwordResetLimiter, passwordResetController.resetPassword);
router.post('/verify-reset-token', passwordResetLimiter, passwordResetController.verifyResetToken);

export default router;
