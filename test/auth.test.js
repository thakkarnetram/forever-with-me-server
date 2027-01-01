import {createRequire} from 'node:module';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);
const jwt = require('jsonwebtoken');
const {api, mailer, sent, signIn} = require('./helpers.cjs');
const env = require('../src/config/env');
const secure = require('../src/crypto/crypto');
const User = require('../src/models/user');
const Otp = require('../src/models/otp');

const email = 'a@example.com';
const wrongCode = code => (code === '000000' ? '111111' : '000000');

test('signs in, and the same email in another case is the same account', async () => {
  const first = await signIn('Someone@Example.com');
  await signIn('someone@example.com');
  expect(first.user.email).toBe('someone@example.com');
  expect(await User.countDocuments()).toBe(1);
});

test('a code works once, and wrong codes run out', async () => {
  await signIn(email);
  await api('post', '/verify-otp').send({email, code: sent[0].code}).expect(400);

  await api('post', '/start-auth').send({email}).expect(200);
  const {code} = sent[1];
  await Promise.all(
    Array.from({length: 5}, () =>
      api('post', '/verify-otp').send({email, code: wrongCode(code)}).expect(400),
    ),
  );
  await api('post', '/verify-otp').send({email, code}).expect(400);
});

test('expired codes are refused', async () => {
  await api('post', '/start-auth').send({email}).expect(200);
  await Otp.updateMany({}, {expiresAt: new Date(Date.now() - 1)});
  await api('post', '/verify-otp').send({email, code: sent[0].code}).expect(400);
});

test('a failed email can be retried straight away', async () => {
  const working = mailer.sendCode;
  mailer.sendCode = async () => {
    throw new Error('smtp down');
  };
  await api('post', '/start-auth').send({email}).expect(502);
  mailer.sendCode = working;
  await signIn(email);
});

test('refresh works until logout', async () => {
  const {refreshToken} = await signIn(email);
  const {body} = await api('post', '/refresh').send({refreshToken}).expect(200);
  await api('get', '/sync', body.token).expect(200);
  await api('post', '/logout').send({refreshToken}).expect(204);
  await api('post', '/refresh').send({refreshToken}).expect(401);
});

test('missing, invalid and expired tokens are refused', async () => {
  const {user} = await signIn(email);
  await api('get', '/sync').expect(401);
  await api('get', '/sync', 'nonsense').expect(401);
  const expired = jwt.sign({}, env.jwtSecret, {subject: user.id, expiresIn: -1});
  await api('get', '/sync', expired).expect(401);
});

test('a bad sign-in request gets a 400', async () => {
  await api('post', '/start-auth').send({email: 'nope'}).expect(400);
  await api('post', '/start-auth').send({email: {$gt: ''}}).expect(400);
  await api('post', '/start-auth').expect(400);
  await api('post', '/start-auth').type('json').send('{bad').expect(400);
});

test('a new account stores the email encrypted, with a working recovery key', async () => {
  const {user} = await signIn('secret@example.com');
  const stored = await User.findById(user.id).lean();
  expect(JSON.stringify(stored)).not.toContain('secret@');
  const recovered = secure.recoverDataKey(process.env.TEST_RECOVERY_PRIVATE_KEY, stored.dataKey);
  expect(secure.decryptText(recovered, stored.email, `user:${user.id}:email`)).toBe(
    'secret@example.com',
  );
});
