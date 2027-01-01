import {createRequire} from 'node:module';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);
const mongoose = require('mongoose');
const {api, createAccount, uuid} = require('./helpers.cjs');

test('nothing personal is readable in the database', async () => {
  const {token} = await createAccount('secret@example.com');
  const personId = uuid();
  await api('put', `/loved-ones/${personId}`, token)
    .send({name: 'Kamla', relationship: 'grandmother', birthDate: '1941'})
    .expect(200);
  await api('put', `/sayings/${uuid()}`, token)
    .send({lovedOneId: personId, text: 'ચિંતા ના કર', language: 'gu', meaning: 'Do not worry'})
    .expect(200);

  await api('put', `/memories/${uuid()}`, token)
    .send({lovedOneId: personId, text: 'Diwali terrace', place: 'Ahmedabad'})
    .expect(200);
  await api('put', `/letters/${uuid()}`, token).send({text: 'Dear diary'}).expect(200);

  let dump = '';
  for (const {name} of await mongoose.connection.db.listCollections().toArray()) {
    dump += JSON.stringify(await mongoose.connection.db.collection(name).find().toArray());
  }
  expect(dump).toContain(personId); // the records really are in what we searched
  for (const word of ['Kamla', 'grandmother', '1941"', 'ચિંતા', 'worry', 'Diwali', 'Ahmedabad', 'diary']) {
    expect(dump).not.toContain(word);
  }

  const {body} = await api('get', '/sync', token).expect(200);
  expect(body.changes.lovedOnes[0].name).toBe('Kamla');
  expect(body.changes.sayings[0].text).toBe('ચિંતા ના કર');
});

test('one account can never see or change another', async () => {
  const a = await createAccount('a@example.com');
  const b = await createAccount('b@example.com');
  const personId = uuid();
  await api('put', `/loved-ones/${personId}`, a.token).send({name: 'Kamla'}).expect(200);

  await api('put', `/loved-ones/${personId}`, b.token).send({name: 'Changed'}).expect(409);
  await api('delete', `/loved-ones/${personId}`, b.token).expect(204);
  await api('put', `/sayings/${uuid()}`, b.token)
    .send({lovedOneId: personId, text: 'x'})
    .expect(422);

  const theirs = await api('get', '/sync', b.token).expect(200);
  expect(theirs.body.changes).toEqual({lovedOnes: [], sayings: [], memories: [], letters: []});
  const mine = await api('get', '/sync', a.token).expect(200);
  expect(mine.body.changes.lovedOnes[0].name).toBe('Kamla');
});
