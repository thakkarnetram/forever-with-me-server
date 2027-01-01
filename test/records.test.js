import {createRequire} from 'node:module';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);
const {api, createAccount, uuid} = require('./helpers.cjs');

test('saving is repeatable, clears emptied fields, and keeps the original date', async () => {
  const {token} = await createAccount();
  const id = uuid();
  const createdAt = '2025-01-02T03:04:05.000Z';
  await api('put', `/loved-ones/${id}`, token)
    .send({name: 'A', birthDate: '1941', createdAt})
    .expect(200);
  const {body} = await api('put', `/loved-ones/${id}`, token).send({name: 'B'}).expect(200);
  expect(body.name).toBe('B');
  expect(body.birthDate).toBeUndefined();
  expect(body.createdAt).toBe(createdAt);
});

test('deleting a person erases their sayings and cannot be undone by an old save', async () => {
  const {token} = await createAccount();
  const personId = uuid();
  const sayingId = uuid();
  const saying = {lovedOneId: personId, text: 'Call me when you reach.'};
  await api('put', `/loved-ones/${personId}`, token).send({name: 'Kamla'}).expect(200);
  await api('put', `/sayings/${sayingId}`, token).send(saying).expect(200);
  await api('delete', `/loved-ones/${personId}`, token).expect(204);

  const {body} = await api('get', '/sync', token).expect(200);
  expect(body.changes.lovedOnes).toEqual([{id: personId, deleted: true}]);
  expect(body.changes.sayings).toEqual([{id: sayingId, deleted: true}]);
  await api('put', `/loved-ones/${personId}`, token).send({name: 'Kamla'}).expect(410);
  await api('put', `/sayings/${sayingId}`, token).send(saying).expect(410);
});

test('a letter to myself outlives the person; a letter to them does not', async () => {
  const {token} = await createAccount();
  const personId = uuid();
  const toThem = uuid();
  const toMyself = uuid();
  await api('put', `/loved-ones/${personId}`, token).send({name: 'Kamla'}).expect(200);
  await api('put', `/letters/${toThem}`, token)
    .send({lovedOneId: personId, text: 'Dear Kamla'})
    .expect(200);
  await api('put', `/letters/${toMyself}`, token).send({text: 'Today was hard'}).expect(200);
  await api('delete', `/loved-ones/${personId}`, token).expect(204);

  const {body} = await api('get', '/sync', token).expect(200);
  const byId = Object.fromEntries(body.changes.letters.map(letter => [letter.id, letter]));
  expect(byId[toThem]).toEqual({id: toThem, deleted: true});
  expect(byId[toMyself].text).toBe('Today was hard');
});

test('a bad record gets a 400', async () => {
  const {token} = await createAccount();
  await api('put', '/loved-ones/not-an-id', token).send({name: 'A'}).expect(400);
  await api('put', `/loved-ones/${uuid()}`, token).send({name: ' '}).expect(400);
});
