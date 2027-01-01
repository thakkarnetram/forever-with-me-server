import {createRequire} from 'node:module';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);
const crypto = require('crypto');
const {api, createAccount, signIn, uuid} = require('./helpers.cjs');
const Photo = require('../src/models/photo');

const picture = (size = 150 * 1024) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), crypto.randomBytes(size - 3)]);
const upload = (token, id, bytes = picture()) =>
  api('put', `/photos/${id}`, token).send({data: bytes.toString('base64')});
const addPerson = async (token, more) => {
  const id = uuid();
  await api('put', `/loved-ones/${id}`, token).send({name: 'Kamla', ...more}).expect(200);
  return id;
};
const stored = () => Photo.distinct('_id');

test('a photo comes back exactly as sent, and is encrypted in the database', async () => {
  const {token} = await createAccount();
  const id = uuid();
  const bytes = picture();
  await upload(token, id, bytes).expect(204);
  const {body} = await api('get', `/photos/${id}`, token).expect(200);
  expect(Buffer.from(body.data, 'base64').equals(bytes)).toBe(true);

  const saved = await Photo.findById(id);
  expect(saved.data.includes(bytes.subarray(0, 64))).toBe(false);
  expect(saved.data.length).toBeLessThan(bytes.length + 100);
});

test('only its owner can see, replace or use a photo', async () => {
  const a = await createAccount('a@example.com');
  const b = await createAccount('b@example.com');
  const id = uuid();
  await upload(a.token, id).expect(204);
  await api('get', `/photos/${id}`, b.token).expect(404);
  await api('get', `/photos/${id}`).expect(401);
  await upload(b.token, id).expect(409);
  await api('put', `/loved-ones/${uuid()}`, b.token).send({name: 'X', photoId: id}).expect(422);
});

test('refuses anything too large or that is not a photo', async () => {
  const {token} = await createAccount();
  await upload(token, uuid(), picture(510 * 1024)).expect(413);
  await upload(token, uuid(), picture(2000 * 1024)).expect(413);
  await upload(token, uuid(), Buffer.from('<html>')).expect(400);
  await upload(undefined, uuid()).expect(401);
});

test('an unused upload expires, a used one never does', async () => {
  const {token} = await createAccount();
  const id = uuid();
  await upload(token, id).expect(204);
  expect((await Photo.findById(id)).purgeAt).toBeInstanceOf(Date);
  await addPerson(token, {photoId: id});
  expect((await Photo.findById(id)).purgeAt).toBeUndefined();
  await upload(token, id).expect(204); // a retry
  expect((await Photo.findById(id)).purgeAt).toBeUndefined();
});

test('a photo is deleted when it is replaced, or its memory or person goes', async () => {
  const {token} = await createAccount();
  const [portrait, first, second, other] = [uuid(), uuid(), uuid(), uuid()];
  for (const id of [portrait, first, second, other]) {
    await upload(token, id).expect(204);
  }
  const lovedOneId = await addPerson(token, {photoId: portrait});
  const [memory, another] = [uuid(), uuid()];
  const save = (id, photoId) =>
    api('put', `/memories/${id}`, token).send({lovedOneId, photoId, text: 'x'}).expect(200);

  await save(memory, first);
  await save(another, other);
  const {body} = await save(memory, second);
  expect(body.photoId).toBe(second);
  expect((await stored()).sort()).toEqual([portrait, second, other].sort());

  await api('delete', `/memories/${another}`, token).expect(204);
  expect((await stored()).sort()).toEqual([portrait, second].sort());
  await api('delete', `/loved-ones/${lovedOneId}`, token).expect(204);
  expect(await stored()).toEqual([]);
});

test('a photo sent for an already deleted memory is not kept', async () => {
  const {token} = await createAccount();
  const lovedOneId = await addPerson(token);
  const [memory, id] = [uuid(), uuid()];
  await api('put', `/memories/${memory}`, token).send({lovedOneId, text: 'x'}).expect(200);
  await api('delete', `/memories/${memory}`, token).expect(204);
  await upload(token, id).expect(204);
  await api('put', `/memories/${memory}`, token).send({lovedOneId, photoId: id}).expect(410);
  const photo = await Photo.findById(id); // null if the database already cleared it
  expect(photo === null || photo.purgeAt <= new Date()).toBe(true);
});

test('deleting an account deletes its photos only', async () => {
  const a = await signIn('a@example.com');
  const b = await createAccount('b@example.com');
  const theirs = uuid();
  await upload(a.token, uuid()).expect(204);
  await upload(b.token, theirs).expect(204);
  await api('delete', '/account', a.token).expect(204);
  expect(await stored()).toEqual([theirs]);
});
