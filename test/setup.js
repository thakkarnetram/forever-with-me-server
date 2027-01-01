import {createRequire} from 'node:module';
import {afterAll, beforeAll, beforeEach} from 'vitest';

const require = createRequire(import.meta.url);
const helpers = require('./helpers.cjs');

beforeAll(helpers.connect);
beforeEach(helpers.reset);
afterAll(helpers.disconnect);
