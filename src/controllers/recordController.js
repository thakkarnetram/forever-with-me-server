const {z} = require('zod');
const Photo = require('../models/photo');
const {KINDS} = require('../models/records');
const {encryptText, decryptText} = require('../crypto/crypto');
const {HttpError} = require('../middleware/errors');

const SYNC_OVERLAP = 10 * 1000;

const idSchema = z.uuid();
const metaSchema = z.object({
  createdAt: z.iso.datetime().optional(),
  lovedOneId: idSchema.optional(),
  photoId: idSchema.optional(),
});
const sinceSchema = z.object({since: z.iso.datetime().optional()});

const contextFor = (kindName, id, field) => `${kindName}:${id}:${field}`;

const toJson = (kindName, record, dataKey) => {
  if (record.deletedAt) {
    return {id: record._id, deleted: true};
  }
  const json = {id: record._id, createdAt: record.createdAt, updatedAt: record.updatedAt};
  if (record.lovedOneId) {
    json.lovedOneId = record.lovedOneId;
  }
  if (record.photoId) {
    json.photoId = record.photoId;
  }
  for (const [field, sealed] of record.fields) {
    json[field] = decryptText(dataKey, sealed, contextFor(kindName, record._id, field));
  }
  return json;
};

// Pictures go first. If this stops halfway, the phone's retry finishes the job.
const erase = async (kind, filter, now) => {
  if (kind.hasPhoto) {
    const photoIds = await kind.model.distinct('photoId', filter);
    await Photo.deleteMany({_id: {$in: photoIds.filter(Boolean)}, owner: filter.owner});
  }
  await kind.model.updateMany(filter, {
    $set: {deletedAt: now, updatedAt: now},
    $unset: {fields: 1, photoId: 1},
  });
};

// Create or replace. Safe to repeat, so the phone can retry after a dropped connection.
exports.save = kindName => async (req, res) => {
  const kind = KINDS[kindName];
  const owner = req.user._id;
  const id = idSchema.parse(req.params.id);
  const meta = metaSchema.parse(req.body);
  const content = kind.fields.parse(req.body);

  const needsPerson = kind.belongsToLovedOne === true || (kind.belongsToLovedOne && meta.lovedOneId);
  if (needsPerson) {
    const person = await KINDS.lovedOnes.model.findOne({_id: meta.lovedOneId ?? '', owner});
    if (!person) {
      throw new HttpError(422, 'This person could not be found.');
    }
    if (person.deletedAt) {
      throw new HttpError(410, 'This person has been removed.');
    }
  }

  const photoId = kind.hasPhoto ? meta.photoId : undefined;
  const before = await kind.model.findOne({_id: id, owner, deletedAt: null});
  if (photoId) {
    const photo = await Photo.updateOne({_id: photoId, owner}, {$unset: {purgeAt: 1}});
    if (!photo.matchedCount) {
      throw new HttpError(422, 'The photo has not arrived yet.');
    }
  }

  const fields = {};
  for (const [field, value] of Object.entries(content)) {
    if (value) {
      fields[field] = encryptText(req.dataKey, value, contextFor(kindName, id, field));
    }
  }

  const now = new Date();
  let record;
  try {
    record = await kind.model.findOneAndUpdate(
      {_id: id, owner, deletedAt: null},
      {
        $set: {
          fields,
          updatedAt: now,
          ...(needsPerson && {lovedOneId: meta.lovedOneId}),
          ...(photoId && {photoId}),
        },
        $unset: {
          ...(!needsPerson && {lovedOneId: 1}),
          ...(!photoId && {photoId: 1}),
        },
        $setOnInsert: {createdAt: meta.createdAt ? new Date(meta.createdAt) : now},
      },
      {upsert: true, new: true},
    );
  } catch (err) {
    if (err.code !== 11000) {
      throw err;
    }
    if (photoId) {
      await Photo.updateOne({_id: photoId, owner}, {$set: {purgeAt: now}}); // nothing uses it
    }
    // The id exists but isn't an active record of this user's.
    if (await kind.model.exists({_id: id, owner, deletedAt: {$ne: null}})) {
      throw new HttpError(410, 'This has already been deleted.');
    }
    throw new HttpError(409, 'This could not be saved.');
  }
  if (before?.photoId && before.photoId !== photoId) {
    await Photo.deleteOne({_id: before.photoId, owner});
  }
  res.json(toJson(kindName, record, req.dataKey));
};

exports.remove = kindName => async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const owner = req.user._id;
  const now = new Date();
  await erase(KINDS[kindName], {_id: id, owner, deletedAt: null}, now);
  if (kindName === 'lovedOnes') {
    const belongings = Object.values(KINDS).filter(kind => kind.belongsToLovedOne);
    await Promise.all(
      belongings.map(kind => erase(kind, {lovedOneId: id, owner, deletedAt: null}, now)),
    );
  }
  res.status(204).end();
};

// Everything changed since the last sync. The overlap covers writes that were
// still landing when the previous cursor was taken.
exports.sync = async (req, res) => {
  const {since} = sinceSchema.parse(req.query);
  const cursor = new Date().toISOString();
  const filter = {owner: req.user._id};
  if (since) {
    filter.updatedAt = {$gte: new Date(new Date(since).getTime() - SYNC_OVERLAP)};
  }
  const changes = {};
  for (const [kindName, kind] of Object.entries(KINDS)) {
    const records = await kind.model.find(filter);
    changes[kindName] = records.map(record => toJson(kindName, record, req.dataKey));
  }
  res.json({cursor, changes});
};
