const mongoose = require('mongoose');
const env = require('./src/config/env');
const app = require('./src/app');

const start = async () => {
  await mongoose.connect(env.atlasUri);
  app.listen(env.port, () => console.log(`Server is running on port ${env.port}`));
};

start().catch(err => {
  console.error('Could not start:', err.message);
  process.exit(1);
});
