const express = require('express');
const {rateLimit} = require('express-rate-limit');
const auth = require('../controllers/authController');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

const limit = max =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    message: {message: 'Too many tries. Please wait a few minutes.'},
  });

router.post('/start-auth', limit(20), auth.startAuth);
router.post('/verify-otp', limit(30), auth.verifyOtp);
router.post('/refresh', limit(100), auth.refresh);
router.post('/logout', limit(100), auth.logout);
router.delete('/account', requireAuth, auth.deleteAccount);

module.exports = router;
