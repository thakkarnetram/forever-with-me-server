// Usage: npm run setup:keys -- "<path outside this repo>/recovery-key.pem"
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const envPath = process.env.ENV_FILE || path.join(root, '.env.dev');
const KEYS = ['SECRET_KEY', 'MASTER_KEY', 'INDEX_KEY', 'RECOVERY_PUBLIC_KEY'];

const fail = message => {
  console.error(message);
  process.exit(1);
};

const target = process.argv[2] && path.resolve(process.argv[2]);
if (!target) {
  fail('Say where to save the recovery key, e.g. npm run setup:keys -- "D:/Safe/recovery-key.pem"');
}
const relative = path.relative(root, target);
if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
  fail('Save the recovery key outside this repo.');
}
if (!fs.existsSync(path.dirname(target))) {
  fail(`That folder does not exist: ${path.dirname(target)}`);
}
if (!fs.existsSync(envPath)) {
  fail(`${envPath} does not exist yet. Copy .env.example to .env.dev and fill in ATLAS_URI first.`);
}

const text = fs.readFileSync(envPath, 'utf8');
const current = require('dotenv').parse(text);
if (current.MASTER_KEY || current.INDEX_KEY || current.RECOVERY_PUBLIC_KEY) {
  fail('Encryption keys are already set. Replacing them would make saved data unreadable.');
}

const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {
  modulusLength: 3072,
  publicKeyEncoding: {type: 'spki', format: 'pem'},
  privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
});
// `wx` refuses to overwrite an earlier recovery key.
fs.writeFileSync(target, privateKey, {flag: 'wx', mode: 0o600});

const values = {
  SECRET_KEY: crypto.randomBytes(48).toString('base64'),
  MASTER_KEY: crypto.randomBytes(32).toString('base64'),
  INDEX_KEY: crypto.randomBytes(32).toString('base64'),
  RECOVERY_PUBLIC_KEY: Buffer.from(publicKey).toString('base64'),
};
const kept = text
  .split(/\r?\n/)
  .filter(line => !KEYS.some(name => line.trim().startsWith(`${name}=`)))
  .join('\n')
  .trimEnd();
const added = KEYS.map(name => `${name}=${values[name]}`).join('\n');
fs.writeFileSync(envPath, `${kept}\n${added}\n`);

console.log(`Keys added to ${envPath}`);
console.log(`Recovery key saved to ${target}`);
console.log('Move the recovery key to your password manager, print a copy, then delete the file.');
