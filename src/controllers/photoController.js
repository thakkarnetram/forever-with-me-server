const {z} = require('zod');
const Photo = require('../models/photo');
const {encryptBytes, decryptBytes} = require('../crypto/crypto');
const {HttpError} = require('../middleware/errors');

// The phone aims for 150 KB. This leaves room for very detailed pictures.
const MAX_BYTES = 500 * 1024;
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);

const idSchema = z.uuid();
const bodySchema = z.object({data: z.base64()});
const contextFor = id => `photos:${id}:data`;

// Safe to repeat, so the phone can retry after a dropped connection.
exports.save = async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const picture = Buffer.from(bodySchema.parse(req.body).data, 'base64');
  if (picture.length > MAX_BYTES) {
    throw new HttpError(413, 'This photo is too large.');
  }
  if (!picture.subarray(0, 3).equals(JPEG_START)) {
    throw new HttpError(400, 'This is not a photo we can keep.');
  }
  try {
    await Photo.updateOne(
      {_id: id, owner: req.user._id},
      {
        $set: {data: encryptBytes(req.dataKey, picture, contextFor(id))},
        $setOnInsert: {purgeAt: new Date(Date.now() + Photo.UNUSED_LIFETIME)},
      },
      {upsert: true},
    );
  } catch (err) {
    if (err.code === 11000) {
      throw new HttpError(409, 'This could not be saved.');
    }
    throw err;
  }
  res.status(204).end();
};

exports.get = async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const photo = await Photo.findOne({_id: id, owner: req.user._id});
  if (!photo) {
    throw new HttpError(404, 'This photo could not be found.');
  }
  res.json({data: decryptBytes(req.dataKey, photo.data, contextFor(id)).toString('base64')});
};
