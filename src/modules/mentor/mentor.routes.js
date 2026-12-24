const express = require('express');
const router = express.Router();
const mentorController = require('./mentor.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/', ensureAuth, requirePermission('mentor.manage'), asyncHandler(mentorController.index));
router.post('/', ensureAuth, requirePermission('mentor.manage'), asyncHandler(mentorController.store));
router.post('/:id/update', ensureAuth, requirePermission('mentor.manage'), asyncHandler(mentorController.update));

module.exports = router;