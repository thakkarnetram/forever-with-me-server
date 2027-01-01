import {createRequire} from 'node:module';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);
const {api, sent} = require('./helpers.cjs');
const Otp = require('../src/models/otp');

test('limits how often codes are sent, even for simultaneous requests', async () => {
  const email = 'a@example.com';
  const results = await Promise.all([1, 2, 3].map(() => api('post', '/start-auth').send({email})));
  expect(results.map(r => r.status).sort()).toEqual([200, 429, 429]);
  expect(sent).toHaveLength(1);

  await Otp.updateMany({}, {lastSentAt: new Date(Date.now() - 60000), sentInWindow: 5});
  const res = await api('post', '/start-auth').send({email}).expect(429);
  expect(res.body.retryAfter).toBeGreaterThan(60);
});

test('too many sign-in requests from one address are blocked', async () => {
  const statuses = [];
  for (let i = 0; i < 21; i++) {
    const res = await api('post', '/start-auth').send({email: `person${i}@example.com`});
    statuses.push(res.status);
  }
  expect(statuses).toEqual([...Array(20).fill(200), 429]);
});
