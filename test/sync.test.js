import {createRequire} from 'node:module';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);
const {api, createAccount, uuid} = require('./helpers.cjs');

test('sync returns only recent changes', async () => {
  const {token} = await createAccount();
  await api('put', `/loved-ones/${uuid()}`, token).send({name: 'Kamla'}).expect(200);
  const everything = await api('get', '/sync', token).expect(200);
  expect(everything.body.changes.lovedOnes).toHaveLength(1);

  const later = new Date(Date.now() + 60000).toISOString();
  const {body} = await api('get', `/sync?since=${later}`, token).expect(200);
  expect(body.changes.lovedOnes).toEqual([]);
});
