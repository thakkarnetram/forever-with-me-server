// CommonJS on purpose: the tests must share the server's own copy of each module.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const env = require('../src/config/env');
const mailer = require('../src/services/mailer');
const secure = require('../src/crypto/crypto');
const app = require('../src/app');
const User = require('../src/models/user');

const sent = []; // sign-in codes "emailed" during the current test
let address = 0;

const connect = async () => {
  await mongoose.connect(env.atlasUri);
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
};
const disconnect = () => mongoose.disconnect();

const reset = async () => {
  sent.length = 0;
  address += 1;
  mailer.sendCode = async (email, code) => void sent.push({email, code});
  await Promise.all(Object.values(mongoose.models).map(model => model.deleteMany({})));
};

const api = (method, path, token) => {
  const req = request(app)[method](`/api/v1${path}`).set('X-Forwarded-For', `10.0.0.${address}`);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

// The real sign-in, for tests about signing in.
const signIn = async email => {
  await api('post', '/start-auth').send({email}).expect(200);
  const res = await api('post', '/verify-otp').send({email, code: sent.at(-1).code}).expect(200);
  return res.body;
};

// An account made directly in the database, for every other test. It keeps
// them independent of the sign-in code.
const createAccount = async (email = 'a@example.com') => {
  const _id = new mongoose.Types.ObjectId();
  const {dataKey, wrapped} = secure.createDataKey(_id);
  await User.create({
    _id,
    emailHash: secure.emailHash(email),
    email: secure.encryptText(dataKey, email, `user:${_id}:email`),
    dataKey: wrapped,
  });
  const token = jwt.sign({}, env.jwtSecret, {subject: String(_id), expiresIn: '15m'});
  return {token, user: {id: String(_id), email}};
};

module.exports = {
  app,
  api,
  connect,
  createAccount,
  disconnect,
  mailer,
  reset,
  sent,
  signIn,
  uuid: () => crypto.randomUUID(),
};
