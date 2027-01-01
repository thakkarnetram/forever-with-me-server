const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const {z} = require('zod');
const env = require('../config/env');
const User = require('../models/user');
const Otp = require('../models/otp');
const Photo = require('../models/photo');
const Session = require('../models/session');
const {KINDS} = require('../models/records');
const secure = require('../crypto/crypto');
const mailer = require('../services/mailer');
const {HttpError} = require('../middleware/errors');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const CODE_LIFETIME = 10 * MINUTE;
const RESEND_WAIT = 45 * 1000;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;
const SESSION_LIFETIME = 180 * DAY;

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Please check the email address.'));
const startBody = z.object({email});
const verifyBody = z.object({email, code: z.string().regex(/^\d{6}$/, 'The code has 6 digits.')});
const refreshBody = z.object({refreshToken: z.string().min(1).max(200)});

const accessToken = userId =>
  jwt.sign({}, env.jwtSecret, {subject: String(userId), expiresIn: '15m', algorithm: 'HS256'});

const wait = seconds =>
  new HttpError(429, 'Please wait a little before asking for another code.', {
    retryAfter: Math.max(1, Math.ceil(seconds)),
  });

exports.startAuth = async (req, res) => {
  const body = startBody.parse(req.body);
  const emailHash = secure.emailHash(body.email);
  const now = Date.now();

  const existing = await Otp.findOne({emailHash});
  const sinceLast = existing?.lastSentAt ? now - existing.lastSentAt : Infinity;
  if (sinceLast < RESEND_WAIT) {
    throw wait((RESEND_WAIT - sinceLast) / 1000);
  }
  const windowAge = existing?.windowStart ? now - existing.windowStart : Infinity;
  const inWindow = windowAge < HOUR;
  if (inWindow && existing.sentInWindow >= MAX_CODES_PER_HOUR) {
    throw wait((HOUR - windowAge) / 1000);
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const windowStart = inWindow ? existing.windowStart : new Date(now);
  try {
    // Matching on lastSentAt means two requests at once can't both send.
    await Otp.findOneAndUpdate(
      {emailHash, lastSentAt: existing?.lastSentAt ?? null},
      {
        codeHash: secure.codeHash(body.email, code),
        expiresAt: new Date(now + CODE_LIFETIME),
        attempts: 0,
        lastSentAt: new Date(now),
        windowStart,
        sentInWindow: inWindow ? existing.sentInWindow + 1 : 1,
        purgeAt: new Date(windowStart.getTime() + HOUR + CODE_LIFETIME),
      },
      {upsert: true},
    );
  } catch (err) {
    if (err.code === 11000) {
      throw wait(RESEND_WAIT / 1000);
    }
    throw err;
  }

  try {
    await mailer.sendCode(body.email, code);
  } catch (err) {
    console.error(`Could not send a sign-in email: ${err.code || err.name}`);
    await Otp.updateOne({emailHash}, {$set: {lastSentAt: null}, $unset: {codeHash: 1}});
    throw new HttpError(502, "We couldn't send the email. Please try again.");
  }
  // The same answer whether or not an account exists.
  res.json({message: 'Code sent', resendAfter: RESEND_WAIT / 1000});
};

const findOrCreateUser = async address => {
  const emailHash = secure.emailHash(address);
  const existing = await User.findOne({emailHash});
  if (existing) {
    return existing;
  }
  const _id = new mongoose.Types.ObjectId();
  const {dataKey, wrapped} = secure.createDataKey(_id);
  return User.create({
    _id,
    emailHash,
    email: secure.encryptText(dataKey, address, `user:${_id}:email`),
    dataKey: wrapped,
  });
};

exports.verifyOtp = async (req, res) => {
  const body = verifyBody.parse(req.body);
  const emailHash = secure.emailHash(body.email);

  // Count the attempt before checking it, so parallel guesses can't slip through.
  const otp = await Otp.findOneAndUpdate(
    {
      emailHash,
      codeHash: {$type: 'string'},
      expiresAt: {$gt: new Date()},
      attempts: {$lt: MAX_ATTEMPTS},
    },
    {$inc: {attempts: 1}},
  );
  if (!otp) {
    throw new HttpError(400, 'That code has expired. Please ask for a new one.');
  }
  if (!secure.sameHash(otp.codeHash, secure.codeHash(body.email, body.code))) {
    throw new HttpError(400, "That code doesn't match. Please check it.");
  }
  const used = await Otp.findOneAndDelete({_id: otp._id, codeHash: otp.codeHash});
  if (!used) {
    throw new HttpError(400, 'That code has already been used.');
  }

  const user = await findOrCreateUser(body.email);
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  await Session.create({
    user: user._id,
    tokenHash: secure.tokenHash(refreshToken),
    expiresAt: new Date(Date.now() + SESSION_LIFETIME),
  });
  res.json({
    token: accessToken(user._id),
    refreshToken,
    user: {id: user.id, email: body.email},
  });
};

// The refresh token is not replaced on use: on a bad connection a lost reply
// would otherwise sign someone out.
exports.refresh = async (req, res) => {
  const {refreshToken} = refreshBody.parse(req.body);
  const session = await Session.findOneAndUpdate(
    {tokenHash: secure.tokenHash(refreshToken), expiresAt: {$gt: new Date()}},
    {expiresAt: new Date(Date.now() + SESSION_LIFETIME)},
  );
  if (!session) {
    throw new HttpError(401, 'Please sign in again.');
  }
  res.json({token: accessToken(session.user)});
};

exports.logout = async (req, res) => {
  const {refreshToken} = refreshBody.parse(req.body);
  await Session.deleteOne({tokenHash: secure.tokenHash(refreshToken)});
  res.status(204).end();
};

exports.deleteAccount = async (req, res) => {
  const owner = req.user._id;
  // The user goes first: it holds the only copies of the data key, so from here
  // on anything left behind can't be read.
  await req.user.deleteOne();
  await Promise.all([
    Session.deleteMany({user: owner}),
    Photo.deleteMany({owner}),
    ...Object.values(KINDS).map(kind => kind.model.deleteMany({owner})),
  ]);
  res.status(204).end();
};
