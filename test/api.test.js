const {recoveryPrivateKey} = require('./helpers');
const {test, before, after, beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const {MongoMemoryServer} = require('mongodb-memory-server');
const mailer = require('../src/services/mailer');
const secure = require('../src/crypto/crypto');
const app = require('../src/app');
const User = require('../src/models/user');
const Otp = require('../src/models/otp');

let mongo;
let sent;
let address = 0;
const uuid = () => crypto.randomUUID();
const api = (method, path, token) => {
  const req = request(app)[method](`/api/v1${path}`).set('X-Forwarded-For', `10.0.0.${address}`);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};
const signIn = async email => {
  await api('post', '/start-auth').send({email}).expect(200);
  const res = await api('post', '/verify-otp').send({email, code: sent.at(-1).code}).expect(200);
  return res.body;
};
const wrongCode = code => (code === '000000' ? '111111' : '000000');

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
});
after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  sent = [];
  address += 1;
  mailer.sendCode = async (email, code) => sent.push({email, code});
  await Promise.all(Object.values(mongoose.models).map(model => model.deleteMany({})));
});

test('signs in, and the same email in another case is the same account', async () => {
  const first = await signIn('Someone@Example.com');
  await signIn('someone@example.com');
  assert.equal(first.user.email, 'someone@example.com');
  assert.equal(await User.countDocuments(), 1);
});

test('a code works once, and wrong codes run out', async () => {
  const email = 'a@example.com';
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
  const email = 'a@example.com';
  await api('post', '/start-auth').send({email}).expect(200);
  await Otp.updateMany({}, {expiresAt: new Date(Date.now() - 1)});
  await api('post', '/verify-otp').send({email, code: sent[0].code}).expect(400);
});

test('limits how often codes are sent, even for simultaneous requests', async () => {
  const email = 'a@example.com';
  const results = await Promise.all([1, 2, 3].map(() => api('post', '/start-auth').send({email})));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 429, 429]);
  assert.equal(sent.length, 1);

  await Otp.updateMany({}, {lastSentAt: new Date(Date.now() - 60000), sentInWindow: 5});
  const res = await api('post', '/start-auth').send({email}).expect(429);
  assert.ok(res.body.retryAfter > 60);
});

test('a failed email can be retried straight away', async () => {
  const email = 'a@example.com';
  const working = mailer.sendCode;
  mailer.sendCode = async () => {
    throw new Error('smtp down');
  };
  await api('post', '/start-auth').send({email}).expect(502);
  mailer.sendCode = working;
  await signIn(email);
});

test('refresh works until logout; bad or expired tokens are refused', async () => {
  const {refreshToken, user} = await signIn('a@example.com');
  const {body} = await api('post', '/refresh').send({refreshToken}).expect(200);
  await api('get', '/sync', body.token).expect(200);
  await api('post', '/logout').send({refreshToken}).expect(204);
  await api('post', '/refresh').send({refreshToken}).expect(401);

  await api('get', '/sync').expect(401);
  await api('get', '/sync', 'nonsense').expect(401);
  const expired = jwt.sign({}, 'test-secret', {subject: user.id, expiresIn: -1});
  await api('get', '/sync', expired).expect(401);
});

test('nothing personal is readable in the database', async () => {
  const {token, user} = await signIn('secret@example.com');
  const personId = uuid();
  await api('put', `/loved-ones/${personId}`, token)
    .send({name: 'Kamla', relationship: 'grandmother', birthDate: '1941'})
    .expect(200);
  await api('put', `/sayings/${uuid()}`, token)
    .send({lovedOneId: personId, text: 'ચિંતા ના કર', language: 'gu', meaning: 'Do not worry'})
    .expect(200);

  let dump = '';
  for (const {name} of await mongoose.connection.db.listCollections().toArray()) {
    dump += JSON.stringify(await mongoose.connection.db.collection(name).find().toArray());
  }
  for (const word of ['secret@', 'Kamla', 'grandmother', '1941"', 'ચિંતા', 'worry']) {
    assert.ok(!dump.includes(word), `found "${word}" in the database`);
  }

  const {body} = await api('get', '/sync', token).expect(200);
  assert.equal(body.changes.lovedOnes[0].name, 'Kamla');
  assert.equal(body.changes.sayings[0].text, 'ચિંતા ના કર');

  const stored = await User.findById(user.id);
  assert.deepEqual(
    secure.recoverDataKey(recoveryPrivateKey, stored.dataKey),
    secure.unwrapDataKey(user.id, stored.dataKey),
  );
});

test('encrypted values cannot be moved to another field', () => {
  const key = crypto.randomBytes(32);
  const sealed = secure.encryptText(key, 'hello', 'sayings:1:text');
  assert.equal(secure.decryptText(key, sealed, 'sayings:1:text'), 'hello');
  assert.throws(() => secure.decryptText(key, sealed, 'sayings:2:text'));
});

test('one account can never see or change another', async () => {
  const a = await signIn('a@example.com');
  const b = await signIn('b@example.com');
  const personId = uuid();
  await api('put', `/loved-ones/${personId}`, a.token).send({name: 'Kamla'}).expect(200);

  await api('put', `/loved-ones/${personId}`, b.token).send({name: 'Changed'}).expect(409);
  await api('delete', `/loved-ones/${personId}`, b.token).expect(204);
  await api('put', `/sayings/${uuid()}`, b.token)
    .send({lovedOneId: personId, text: 'x'})
    .expect(422);

  const theirs = await api('get', '/sync', b.token);
  assert.deepEqual(theirs.body.changes, {lovedOnes: [], sayings: []});
  const mine = await api('get', '/sync', a.token);
  assert.equal(mine.body.changes.lovedOnes[0].name, 'Kamla');
});

test('saving is repeatable, clears emptied fields, and keeps the original date', async () => {
  const {token} = await signIn('a@example.com');
  const id = uuid();
  const createdAt = '2025-01-02T03:04:05.000Z';
  await api('put', `/loved-ones/${id}`, token).send({name: 'A', birthDate: '1941', createdAt});
  const {body} = await api('put', `/loved-ones/${id}`, token).send({name: 'B'}).expect(200);
  assert.equal(body.name, 'B');
  assert.equal(body.birthDate, undefined);
  assert.equal(body.createdAt, createdAt);
});

test('deleting a person erases their sayings and cannot be undone by an old save', async () => {
  const {token} = await signIn('a@example.com');
  const personId = uuid();
  const saying = {lovedOneId: personId, text: 'Call me when you reach.'};
  const sayingId = uuid();
  await api('put', `/loved-ones/${personId}`, token).send({name: 'Kamla'}).expect(200);
  await api('put', `/sayings/${sayingId}`, token).send(saying).expect(200);
  await api('delete', `/loved-ones/${personId}`, token).expect(204);

  const {body} = await api('get', '/sync', token);
  assert.deepEqual(body.changes, {
    lovedOnes: [{id: personId, deleted: true}],
    sayings: [{id: sayingId, deleted: true}],
  });
  await api('put', `/loved-ones/${personId}`, token).send({name: 'Kamla'}).expect(410);
  await api('put', `/sayings/${sayingId}`, token).send(saying).expect(410);
});

test('sync returns only recent changes', async () => {
  const {token} = await signIn('a@example.com');
  await api('put', `/loved-ones/${uuid()}`, token).send({name: 'Kamla'}).expect(200);
  const later = new Date(Date.now() + 60000).toISOString();
  const {body} = await api('get', `/sync?since=${later}`, token).expect(200);
  assert.deepEqual(body.changes.lovedOnes, []);
});

test('bad input gets a 400', async () => {
  const {token} = await signIn('a@example.com');
  await api('post', '/start-auth').send({email: 'nope'}).expect(400);
  await api('post', '/start-auth').send({email: {$gt: ''}}).expect(400);
  await api('post', '/start-auth').expect(400);
  await api('post', '/start-auth').type('json').send('{bad').expect(400);
  await api('put', '/loved-ones/not-an-id', token).send({name: 'A'}).expect(400);
  await api('put', `/loved-ones/${uuid()}`, token).send({name: ' '}).expect(400);
});

test('deleting an account removes everything and ends every session', async () => {
  const a = await signIn('a@example.com');
  const b = await signIn('b@example.com');
  await api('put', `/loved-ones/${uuid()}`, a.token).send({name: 'Kamla'}).expect(200);
  await api('put', `/loved-ones/${uuid()}`, b.token).send({name: 'Arjun'}).expect(200);
  await api('delete', '/account', a.token).expect(204);
  await api('get', '/sync', a.token).expect(401);
  await api('post', '/refresh').send({refreshToken: a.refreshToken}).expect(401);
  assert.equal(await mongoose.model('LovedOne').countDocuments(), 1);
  assert.equal(await User.countDocuments(), 1);
});

test('too many sign-in requests from one address are blocked', async () => {
  const statuses = [];
  for (let i = 0; i < 21; i++) {
    const res = await api('post', '/start-auth').send({email: `person${i}@example.com`});
    statuses.push(res.status);
  }
  assert.deepEqual(statuses.slice(0, 20), Array(20).fill(200));
  assert.equal(statuses[20], 429);
});
