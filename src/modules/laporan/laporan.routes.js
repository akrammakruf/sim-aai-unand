const express = require('express');
const router = express.Router();
const laporanController = require('./laporan.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/', ensureAuth, requirePermission('laporan.view'), asyncHandler(laporanController.index));
router.post('/', ensureAuth, requirePermission('laporan.submit'), asyncHandler(laporanController.store));

router.get('/:id', ensureAuth, requirePermission('laporan.view'), asyncHandler(laporanController.detail));
router.post('/:id/validate', ensureAuth, requirePermission('laporan.validate'), asyncHandler(laporanController.validate));

module.exports = router;