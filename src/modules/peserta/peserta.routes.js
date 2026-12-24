const express = require('express');
const router = express.Router();
const pesertaController = require('./peserta.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { uploadCsvMiddleware } = require('../../core/middlewares/uploader');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/', ensureAuth, requirePermission('peserta.view'), asyncHandler(pesertaController.index));
router.post('/verify-bulk', ensureAuth, requirePermission('peserta.verify'), asyncHandler(pesertaController.verifyBulk));
router.post('/:id/verify', ensureAuth, requirePermission('peserta.verify'), asyncHandler(pesertaController.verify));

router.get('/template-csv', ensureAuth, requirePermission('peserta.import'), pesertaController.downloadTemplate);
router.get('/import', ensureAuth, requirePermission('peserta.import'), asyncHandler(pesertaController.showImport));
router.post(
  '/import/preview',
  ensureAuth,
  requirePermission('peserta.import'),
  uploadCsvMiddleware.single('csv_file'),
  asyncHandler(pesertaController.previewImport)
);
router.post('/import/commit', ensureAuth, requirePermission('peserta.import'), asyncHandler(pesertaController.commitImport));

module.exports = router;