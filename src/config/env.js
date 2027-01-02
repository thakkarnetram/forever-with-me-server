const path = require('path');

// .env holds the live settings and .env.dev the development ones.
const file = process.env.NODE_ENV === 'production' ? '.env' : '.env.dev';
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({path: path.join(__dirname, '../..', file), quiet: true});
}

const REQUIRED = ['ATLAS_URI', 'SECRET_KEY', 'MASTER_KEY', 'INDEX_KEY', 'RECOVERY_PUBLIC_KEY'];

const missing = REQUIRED.filter(name => !process.env[name]);
if (missing.length) {
  throw new Error(`Missing in ${file}: ${missing.join(', ')}. See .env.example.`);
}

const key32 = name => {
  const key = Buffer.from(process.env[name], 'base64');
  if (key.length !== 32) {
    throw new Error(`${name} must be 32 bytes, base64 encoded. Run: npm run setup:keys`);
  }
  return key;
};

const isProduction = process.env.NODE_ENV === 'production';
const gmailUser = process.env.GMAIL_USER;
const gmailPassword = process.env.GMAIL_APP_PASSWORD;
if (isProduction && !(gmailUser && gmailPassword)) {
  throw new Error('GMAIL_USER and GMAIL_APP_PASSWORD are required in production.');
}

module.exports = {
  isProduction,
  port: process.env.PORT || 8082,
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  atlasUri: process.env.ATLAS_URI,
  jwtSecret: process.env.SECRET_KEY,
  masterKey: key32('MASTER_KEY'),
  indexKey: key32('INDEX_KEY'),
  recoveryPublicKey: Buffer.from(process.env.RECOVERY_PUBLIC_KEY, 'base64').toString('utf8'),
  gmailUser,
  gmailPassword,
};
