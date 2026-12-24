const express = require('express');
const router = express.Router();
const rekapController = require('./rekapitulasi.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { buildAccessScope } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

function requireRekapAccess(req, res, next) {
  const perms = req.userPermissions || new Set();
  if (perms.has('rekapitulasi.view') || perms.has('rekap.view') || perms.has('laporan.view')) {
    return next();
  }
  return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
}

function requireRekapManager(req, res, next) {
  const perms = req.userPermissions || new Set();
  const scope = buildAccessScope(req.session?.user);
  if (perms.has('rekapitulasi.manage') || scope.isUnivAdmin || scope.isFakultasAdmin) {
    return next();
  }
  return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
}

router.get('/', ensureAuth, requireRekapAccess, asyncHandler(rekapController.index));
router.get('/export/csv', ensureAuth, requireRekapAccess, asyncHandler(rekapController.exportCsv));
router.post('/kelulusan/auto', ensureAuth, requireRekapManager, asyncHandler(rekapController.autoKelulusan));
router.post('/kelulusan/:pendaftaranId', ensureAuth, requireRekapManager, asyncHandler(rekapController.updateKelulusan));

module.exports = router;