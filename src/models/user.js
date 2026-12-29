const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    emailHash: {type: String, required: true},
    email: {type: String, required: true}, // encrypted
    dataKey: {
      primary: {type: String, required: true},
      recovery: {type: String, required: true},
    },
  },
  {timestamps: true},
);

// Partial, so accounts from before encryption don't stop the index being built.
userSchema.index(
  {emailHash: 1},
  {unique: true, partialFilterExpression: {emailHash: {$type: 'string'}}},
);

module.exports = mongoose.model('User', userSchema);
