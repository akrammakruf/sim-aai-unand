const express = require('express');
const router = express.Router();
const akademikController = require('./akademik.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/periode', ensureAuth, requirePermission('periode.manage'), asyncHandler(akademikController.indexPeriode));
router.post('/periode', ensureAuth, requirePermission('periode.manage'), asyncHandler(akademikController.storePeriode));
router.post('/periode/:id/activate', ensureAuth, requirePermission('periode.manage'), asyncHandler(akademikController.activatePeriode));
router.post('/periode/:id/close', ensureAuth, requirePermission('periode.manage'), asyncHandler(akademikController.closePeriode));
router.post('/periode/:id/archive', ensureAuth, requirePermission('periode.archive'), asyncHandler(akademikController.archivePeriode));

router.get('/fakultas-prodi', ensureAuth, requirePermission('periode.manage'), asyncHandler(akademikController.indexFakultasProdi));
router.post('/fakultas', ensureAuth, requirePermission('periode.manage'), asyncHandler(akademikController.storeFakultas));
router.post('/prodi', ensureAuth, requirePermission('periode.manage'), asyncHandler(akademikController.storeProdi));

module.exports = router;