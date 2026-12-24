const express = require('express');
const router = express.Router();
const notifController = require('./notif.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/', ensureAuth, asyncHandler(notifController.list));
router.post('/:id/read', ensureAuth, asyncHandler(notifController.markRead));
router.post('/read-all', ensureAuth, asyncHandler(notifController.markAllRead));

module.exports = router;