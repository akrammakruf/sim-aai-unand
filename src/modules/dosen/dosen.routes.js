const express = require('express');
const router = express.Router();
const dosenController = require('./dosen.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

function canManagePembinaMiddleware(req, res, next) {
  const perms = req.userPermissions || new Set();
  const role = req.session?.user?.kode_role;
  if (perms.has('yaumi.manage') || perms.has('rbac.manage') || role === 'pengurus' || role === 'admin_fakultas') {
    return next();
  }
  return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
}

router.get('/', ensureAuth, requirePermission('dosen.view'), asyncHandler(dosenController.index));
router.get('/export/csv', ensureAuth, requirePermission('dosen.view'), asyncHandler(dosenController.exportCsv));
router.post('/create', ensureAuth, canManagePembinaMiddleware, asyncHandler(dosenController.storeDosen));
router.post('/assign-mentor', ensureAuth, canManagePembinaMiddleware, asyncHandler(dosenController.assignMentor));
router.post('/nilai/:pendaftaranId', ensureAuth, requirePermission('dosen.grade'), asyncHandler(dosenController.inputGrade));

module.exports = router;