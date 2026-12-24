const rbacService = require('./rbac.service');
const rbacMiddleware = require('../../core/middlewares/rbac');
const auditService = require('../audit-archive/audit.service');

async function index(req, res) {
  const data = await rbacService.getRbacMatrixData(req.query);

  return res.render('rbac/views/index', {
    title: 'Manajemen Hak Akses & Hirarki RBAC',
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function updateMatrix(req, res) {
  const result = await rbacService.saveMatrixChanges(req.body);

  if (typeof rbacMiddleware.clearPermissionCache === 'function') {
    rbacMiddleware.clearPermissionCache();
  }

  auditService.recordAudit(req, {
    aksi: 'UPDATE_RBAC_MATRIX',
    modul: 'rbac',
    dataBaru: { total_pemetaan_izin: result.totalRules }
  });

  req.session.flash = {
    type: 'success',
    message: `Matriks hak akses RBAC berhasil diperbarui (${result.totalRules} pemetaan izin aktif).`
  };
  return res.redirect('/rbac');
}

async function updateUserRole(req, res) {
  const result = await rbacService.assignUserRole(
    req.params.userId,
    req.body,
    req.session.user
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/rbac');
  }

  auditService.recordAudit(req, {
    aksi: 'CHANGE_USER_ROLE_SCOPE',
    modul: 'rbac',
    recordId: req.params.userId,
    dataBaru: {
      role_baru: result.namaRole,
      fakultas_id: req.body.fakultas_id || null,
      pembina_id: req.body.pembina_id || null
    }
  });

  req.session.flash = {
    type: 'success',
    message: `Role, lingkup fakultas, dan hirarki pembina berhasil diperbarui (${result.namaRole}).`
  };
  return res.redirect('/rbac');
}

async function storeUser(req, res) {
  const result = await rbacService.createStaffAccount(req.body);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/rbac');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_STAFF_ACCOUNT',
    modul: 'rbac',
    recordId: result.newId,
    dataBaru: { username: result.username, role: result.namaRole }
  });

  req.session.flash = {
    type: 'success',
    message: `Akun ${result.username} (${result.namaRole}) berhasil dibuat.`
  };
  return res.redirect('/rbac');
}

module.exports = {
  index,
  updateMatrix,
  updateUserRole,
  storeUser
};