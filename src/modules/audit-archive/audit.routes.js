const express = require('express');
const router = express.Router();
const auditController = require('./audit.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/logs', ensureAuth, requirePermission('audit.view'), asyncHandler(auditController.index));

module.exports = router;