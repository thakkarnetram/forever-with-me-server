import {createRequire} from 'node:module';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);
const mongoose = require('mongoose');
const {api, signIn, uuid} = require('./helpers.cjs');
const User = require('../src/models/user');

test('deleting an account removes everything and ends every session', async () => {
  const a = await signIn('a@example.com');
  const b = await signIn('b@example.com');
  await api('put', `/loved-ones/${uuid()}`, a.token).send({name: 'Kamla'}).expect(200);
  await api('put', `/loved-ones/${uuid()}`, b.token).send({name: 'Arjun'}).expect(200);

  await api('delete', '/account', a.token).expect(204);
  await api('get', '/sync', a.token).expect(401);
  await api('post', '/refresh').send({refreshToken: a.refreshToken}).expect(401);
  expect(await mongoose.model('LovedOne').countDocuments()).toBe(1);
  expect(await User.countDocuments()).toBe(1);
});
