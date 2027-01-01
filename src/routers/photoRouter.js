const express = require('express');
const photos = require('../controllers/photoController');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

// Pictures need a larger body than everything else, and only once signed in.
router
  .route('/photos/:id')
  .all(requireAuth)
  .get(photos.get)
  .put(express.json({limit: '700kb'}), photos.save);

module.exports = router;
