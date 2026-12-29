const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/user');
const {unwrapDataKey} = require('../crypto/crypto');
const {HttpError} = require('./errors');

const requireAuth = async (req, res, next) => {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  let userId;
  try {
    if (scheme !== 'Bearer') {
      throw new Error('No token');
    }
    userId = jwt.verify(token, env.jwtSecret, {algorithms: ['HS256']}).sub;
  } catch {
    throw new HttpError(401, 'Please sign in again.');
  }
  const user = userId && (await User.findById(userId));
  if (!user) {
    throw new HttpError(401, 'Please sign in again.');
  }
  req.user = user;
  req.dataKey = unwrapDataKey(user.id, user.dataKey);
  next();
};

module.exports = requireAuth;
