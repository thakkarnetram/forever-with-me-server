const mongoose = require('mongoose');

const DAY = 24 * 60 * 60 * 1000;

// One encrypted picture. Ids are made on the phone, and a picture never changes:
// choosing a different one makes a new id.
const photoSchema = new mongoose.Schema(
  {
    _id: String,
    owner: {type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true},
    data: {type: Buffer, required: true}, // encrypted
    // Set until a record uses the picture, so abandoned uploads clear themselves.
    purgeAt: Date,
  },
  {versionKey: false},
);
photoSchema.index({owner: 1});
photoSchema.index({purgeAt: 1}, {expireAfterSeconds: 0});

module.exports = mongoose.model('Photo', photoSchema);
module.exports.UNUSED_LIFETIME = DAY;
