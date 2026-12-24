const express = require('express');
const router = express.Router();
const rbacController = require('./rbac.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

function requireRbacAccess(req, res, next) {
  const perms = req.userPermissions || new Set();
  if (perms.has('rbac.manage') || perms.has('rbac.view')) {
    return next();
  }
  return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
}

router.get('/', ensureAuth, requireRbacAccess, asyncHandler(rbacController.index));
router.get('/roles', ensureAuth, requireRbacAccess, asyncHandler(rbacController.index));
router.post('/matrix', ensureAuth, requireRbacAccess, asyncHandler(rbacController.updateMatrix));
router.post('/users', ensureAuth, requireRbacAccess, asyncHandler(rbacController.storeUser));
router.post('/users/:userId/role', ensureAuth, requireRbacAccess, asyncHandler(rbacController.updateUserRole));

module.exports = router;