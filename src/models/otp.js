const mongoose = require('mongoose');

// One document per email. It outlives the code so the hourly limit holds.
const otpSchema = new mongoose.Schema({
  emailHash: {type: String, required: true, unique: true},
  codeHash: String,
  expiresAt: Date,
  attempts: {type: Number, default: 0},
  lastSentAt: Date,
  windowStart: Date,
  sentInWindow: {type: Number, default: 0},
  purgeAt: {type: Date, index: {expires: 0}},
});

module.exports = mongoose.model('Otp', otpSchema);
