import crypto from 'node:crypto';
import {MongoMemoryServer} from 'mongodb-memory-server';

// Runs once, before any test file. Every value is made up here, so the tests
// can never reach the real database, keys or Gmail account.
export default async function globalSetup() {
  const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: {type: 'spki', format: 'pem'},
    privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
  });
  const mongo = await MongoMemoryServer.create();

  Object.assign(process.env, {
    NODE_ENV: 'test',
    ATLAS_URI: mongo.getUri(),
    SECRET_KEY: 'test-secret',
    MASTER_KEY: crypto.randomBytes(32).toString('base64'),
    INDEX_KEY: crypto.randomBytes(32).toString('base64'),
    RECOVERY_PUBLIC_KEY: Buffer.from(publicKey).toString('base64'),
    TEST_RECOVERY_PRIVATE_KEY: privateKey,
    TRUST_PROXY: '1', // lets each test use its own address for rate limits
    GMAIL_USER: '',
    GMAIL_APP_PASSWORD: '',
  });

  return () => mongo.stop();
}
