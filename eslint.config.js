const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  {ignores: ['node_modules/**', 'coverage/**']},
  js.configs.recommended,
  {
    files: ['**/*.{js,cjs}'],
    languageOptions: {sourceType: 'commonjs', globals: globals.node},
  },
  {
    files: ['test/**/*.js'],
    languageOptions: {sourceType: 'module', globals: globals.node},
  },
];
