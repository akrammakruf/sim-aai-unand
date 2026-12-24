const express = require('express');
const router = express.Router();
const yaumiController = require('./yaumi.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/', ensureAuth, requirePermission('yaumi.view'), asyncHandler(yaumiController.index));
router.post('/sesi', ensureAuth, requirePermission('yaumi.manage'), asyncHandler(yaumiController.createSesi));
router.post('/sesi/:id/publish', ensureAuth, requirePermission('yaumi.manage'), asyncHandler(yaumiController.publishSesi));
router.post('/sesi/:id/close', ensureAuth, requirePermission('yaumi.manage'), asyncHandler(yaumiController.closeSesi));
router.post('/submit', ensureAuth, requirePermission('yaumi.submit'), asyncHandler(yaumiController.submitYaumi));
router.get('/export/csv', ensureAuth, requirePermission('yaumi.view'), asyncHandler(yaumiController.exportCsv));

module.exports = router;