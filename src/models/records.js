const mongoose = require('mongoose');
const {z} = require('zod');

// Everything a person saves, except the pictures themselves (see photo.js). Ids are made on the phone so saving works offline.
// Deleted records stay as empty markers so other devices learn about the delete.
const recordSchema = () => {
  const schema = new mongoose.Schema(
    {
      _id: String,
      owner: {type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true},
      lovedOneId: String,
      photoId: String,
      fields: {type: Map, of: String}, // every value encrypted
      createdAt: Date,
      updatedAt: Date,
      deletedAt: {type: Date, default: null},
    },
    {versionKey: false},
  );
  schema.index({owner: 1, updatedAt: 1});
  return schema;
};

const optionalText = max => z.string().trim().max(max).optional();
const partialDate = z
  .string()
  .regex(/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/, 'Use YYYY, YYYY-MM or YYYY-MM-DD')
  .optional();

const KINDS = {
  lovedOnes: {
    path: 'loved-ones',
    hasPhoto: true,
    model: mongoose.model('LovedOne', recordSchema()),
    fields: z.object({
      name: z.string().trim().min(1).max(100),
      relationship: optionalText(60),
      pronouns: z.enum(['name', 'she', 'he', 'they']).optional(),
      birthDate: partialDate,
      passedDate: partialDate,
    }),
  },
  sayings: {
    path: 'sayings',
    belongsToLovedOne: true,
    model: mongoose.model('Saying', recordSchema()),
    fields: z.object({
      text: z.string().trim().min(1).max(2000),
      language: optionalText(20),
      meaning: optionalText(2000),
      context: optionalText(500),
    }),
  },
  // A photo with its story, or a story on its own.
  memories: {
    path: 'memories',
    belongsToLovedOne: true,
    hasPhoto: true,
    model: mongoose.model('Memory', recordSchema()),
    fields: z.object({
      text: optionalText(4000),
      date: partialDate,
      place: optionalText(100),
    }),
  },
  // A letter without a person is one the writer wrote to themselves.
  letters: {
    path: 'letters',
    belongsToLovedOne: 'optional',
    model: mongoose.model('Letter', recordSchema()),
    fields: z.object({
      text: z.string().trim().min(1).max(20000),
    }),
  },
};

module.exports = {KINDS};
