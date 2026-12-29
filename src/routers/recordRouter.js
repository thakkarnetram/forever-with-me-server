const express = require('express');
const records = require('../controllers/recordController');
const requireAuth = require('../middleware/requireAuth');
const {KINDS} = require('../models/records');

const router = express.Router();

router.get('/sync', requireAuth, records.sync);
for (const [kindName, {path}] of Object.entries(KINDS)) {
  router
    .route(`/${path}/:id`)
    .put(requireAuth, records.save(kindName))
    .delete(requireAuth, records.remove(kindName));
}

module.exports = router;
