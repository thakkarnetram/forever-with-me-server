// Reads changed file paths (one per line) and prints the test files to run,
// separated by spaces. Prints "ALL" for the whole suite, or nothing for none.
//
// Every API test loads the whole server, so following imports would always pick
// everything. This map says which tests cover which file instead. A file that is
// not listed runs the whole suite, so forgetting one costs time, not coverage.
const fs = require('fs');
const path = require('path');

const COVERED_BY = {
  'src/controllers/authController.js': ['auth', 'account', 'rateLimits'],
  'src/routers/authRouter.js': ['auth', 'account', 'rateLimits'],
  'src/models/otp.js': ['auth', 'rateLimits'],
  'src/models/session.js': ['auth', 'account'],
  'src/services/mailer.js': ['auth'],
  'src/controllers/recordController.js': ['records', 'sync', 'privacy', 'photos'],
  'src/routers/recordRouter.js': ['records', 'sync', 'privacy', 'photos'],
  'src/models/records.js': ['records', 'sync', 'privacy', 'account', 'photos'],
  'src/controllers/photoController.js': ['photos', 'privacy', 'account'],
  'src/routers/photoRouter.js': ['photos', 'privacy', 'account'],
  'src/models/photo.js': ['photos', 'privacy', 'account'],
};
const NO_TESTS = [/\.md$/, /^\.idea\//, /^\.env\.example$/, /^\.gitignore$/];

const root = path.join(__dirname, '../..');
const exists = file => fs.existsSync(path.join(root, file));
const testFile = name => `test/${name}.test.js`;

const affectedTests = changed => {
  const tests = new Set();
  for (const file of changed) {
    if (NO_TESTS.some(pattern => pattern.test(file))) {
      continue;
    }
    if (/^test\/\w+\.test\.js$/.test(file)) {
      if (exists(file)) {
        tests.add(file); // a deleted test has nothing to run
      }
    } else if (Object.hasOwn(COVERED_BY, file)) {
      COVERED_BY[file].forEach(name => tests.add(testFile(name)));
    } else {
      return 'ALL';
    }
  }
  return [...tests].sort().join(' ');
};

// Stops the map going stale when a listed file or test is renamed or removed.
const stale = [
  ...Object.keys(COVERED_BY),
  ...new Set(Object.values(COVERED_BY).flat().map(testFile)),
].filter(file => !exists(file));
if (stale.length) {
  console.error(`Update COVERED_BY in affected-tests.js. Not found: ${stale.join(', ')}`);
  process.exit(1);
}

const changed = fs.readFileSync(0, 'utf8').split(/\r?\n/).filter(Boolean);
console.log(affectedTests(changed));
