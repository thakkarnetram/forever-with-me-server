const crypto = require('crypto');
const env = require('../config/env');

const VERSION = 'v1';

// AES-256-GCM. `context` is authenticated but not stored, so a value copied
// into another field or document fails to decrypt.
const seal = (key, plain, context) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), body]
    .map(part => (Buffer.isBuffer(part) ? part.toString('base64') : part))
    .join('.');
};

const open = (key, sealed, context) => {
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== VERSION) {
    throw new Error('Unknown encryption version');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]);
};

const encryptText = (key, text, context) => seal(key, Buffer.from(text, 'utf8'), context);
const decryptText = (key, sealed, context) => open(key, sealed, context).toString('utf8');

// Each user's data key is stored wrapped twice. The master key (on the server)
// is used day to day. The recovery copy can only be opened with the private
// key, which is kept offline.
const createDataKey = userId => {
  const dataKey = crypto.randomBytes(32);
  return {
    dataKey,
    wrapped: {
      primary: seal(env.masterKey, dataKey, `dataKey:${userId}`),
      recovery: crypto
        .publicEncrypt({key: env.recoveryPublicKey, oaepHash: 'sha256'}, dataKey)
        .toString('base64'),
    },
  };
};

const unwrapDataKey = (userId, wrapped) =>
  open(env.masterKey, wrapped.primary, `dataKey:${userId}`);

const recoverDataKey = (privateKeyPem, wrapped) =>
  crypto.privateDecrypt(
    {key: privateKeyPem, oaepHash: 'sha256'},
    Buffer.from(wrapped.recovery, 'base64'),
  );

const hmac = (purpose, value) =>
  crypto.createHmac('sha256', env.indexKey).update(`${purpose}:${value}`).digest('hex');

const sameHash = (a, b) =>
  a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

module.exports = {
  encryptText,
  decryptText,
  createDataKey,
  unwrapDataKey,
  recoverDataKey,
  sameHash,
  emailHash: email => hmac('email', email),
  codeHash: (email, code) => hmac('code', `${email}:${code}`),
  tokenHash: token => hmac('token', token),
};
