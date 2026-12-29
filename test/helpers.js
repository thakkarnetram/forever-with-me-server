const crypto = require('crypto');

const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: {type: 'spki', format: 'pem'},
  privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
});

Object.assign(process.env, {
  NODE_ENV: 'test',
  ATLAS_URI: 'set-by-tests',
  SECRET_KEY: 'test-secret',
  MASTER_KEY: crypto.randomBytes(32).toString('base64'),
  INDEX_KEY: crypto.randomBytes(32).toString('base64'),
  RECOVERY_PUBLIC_KEY: Buffer.from(publicKey).toString('base64'),
  TRUST_PROXY: '1', // lets each test use its own address for rate limits
  GMAIL_USER: '',
  GMAIL_APP_PASSWORD: '',
});

module.exports = {recoveryPrivateKey: privateKey};
