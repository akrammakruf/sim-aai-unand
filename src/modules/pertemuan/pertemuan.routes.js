const express = require('express');
const router = express.Router();
const pertemuanController = require('./pertemuan.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/', ensureAuth, requirePermission('pertemuan.view'), asyncHandler(pertemuanController.index));
router.post('/', ensureAuth, requirePermission('pertemuan.manage'), asyncHandler(pertemuanController.store));

router.get('/:id', ensureAuth, requirePermission('pertemuan.view'), asyncHandler(pertemuanController.detail));
router.post('/:id/status', ensureAuth, requirePermission('pertemuan.manage'), asyncHandler(pertemuanController.updateStatus));
router.post('/:id/absensi/ajax', ensureAuth, requirePermission('absensi.manage'), asyncHandler(pertemuanController.saveAbsensiAjax));

module.exports = router;