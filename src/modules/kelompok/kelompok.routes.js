const express = require('express');
const router = express.Router();
const kelompokController = require('./kelompok.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

// Portal Tautan Pendataan & Unggah Pengelompokan per Fakultas (Pra-Asistensi)
router.get('/pendataan/:token', asyncHandler(kelompokController.showPendataanLink));
router.post('/pendataan/:token', asyncHandler(kelompokController.submitPendataanLink));

// Manajemen Kelompok Utama
router.get('/', ensureAuth, requirePermission('kelompok.view'), asyncHandler(kelompokController.index));
router.post('/grouping-links', ensureAuth, requirePermission('grouping_link.manage'), asyncHandler(kelompokController.generateLink));
router.post('/auto-group', ensureAuth, requirePermission('kelompok.auto_group'), asyncHandler(kelompokController.autoGroup));
router.post('/manual', ensureAuth, requirePermission('kelompok.override'), asyncHandler(kelompokController.storeManual));

// Detail & Override Kelompok (Wajib berada di bawah route statis/pendataan)
router.get('/:id', ensureAuth, requirePermission('kelompok.view'), asyncHandler(kelompokController.detail));
router.post('/:id/move-member', ensureAuth, requirePermission('kelompok.override'), asyncHandler(kelompokController.moveMember));
router.post('/:id/change-mentor', ensureAuth, requirePermission('kelompok.override'), asyncHandler(kelompokController.changeMentor));

module.exports = router;