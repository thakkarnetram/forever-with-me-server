import {createRequire} from 'node:module';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);
const crypto = require('crypto');
const secure = require('../src/crypto/crypto');

test('encrypted values cannot be moved to another field', () => {
  const key = crypto.randomBytes(32);
  const sealed = secure.encryptText(key, 'hello', 'sayings:1:text');
  expect(secure.decryptText(key, sealed, 'sayings:1:text')).toBe('hello');
  expect(() => secure.decryptText(key, sealed, 'sayings:2:text')).toThrow();
});

test('the offline recovery key can open a data key', () => {
  const {dataKey, wrapped} = secure.createDataKey('user-1');
  const recovered = secure.recoverDataKey(process.env.TEST_RECOVERY_PRIVATE_KEY, wrapped);
  expect(recovered.equals(dataKey)).toBe(true);
  expect(secure.unwrapDataKey('user-1', wrapped).equals(dataKey)).toBe(true);
  expect(() => secure.unwrapDataKey('user-2', wrapped)).toThrow();
});
