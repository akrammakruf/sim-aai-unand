const { pool } = require('../config/database');
const { appCache } = require('../config/cache');

function clearPermissionCache() {
  const keys = appCache.keys();
  keys.forEach((k) => {
    if (k.startsWith('rbac_perms_')) {
      appCache.del(k);
    }
  });
}

async function getPermissionsByRoleId(roleId) {
  const cacheKey = `rbac_perms_${roleId}`;
  const cached = appCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const [rows] = await pool.query(
    `SELECT p.kode_permission
     FROM role_permissions rp
     JOIN permissions p ON rp.permission_id = p.id
     WHERE rp.role_id = ?`,
    [roleId]
  );

  const permSet = new Set(rows.map((row) => row.kode_permission));
  appCache.set(cacheKey, permSet, 300);
  return permSet;
}

/**
 * Membangun objek cakupan visibilitas data berdasarkan 4 jenis akun SIM-AAI
 */
function buildAccessScope(user) {
  if (!user) {
    return {
      role: 'guest',
      isUnivAdmin: false,
      isFakultasAdmin: false,
      isPembina: false,
      isAsisten: false,
      isPeserta: false,
      fakultasId: null,
      pembinaUserId: null,
      mentorId: null,
      pesertaId: null
    };
  }

  const role = user.kode_role;
  const isUnivAdmin = role === 'pengurus';
  const isFakultasAdmin = role === 'admin_fakultas';
  const isPembina = role === 'pembina' || role === 'dosen';
  const isAsisten = role === 'mentor';
  const isPeserta = role === 'peserta';

  return {
    role,
    isUnivAdmin,
    isFakultasAdmin,
    isPembina,
    isAsisten,
    isPeserta,
    fakultasId: user.fakultas_id || null,
    pembinaUserId: isPembina ? user.id : null,
    mentorId: isAsisten ? (user.mentor_id || null) : null,
    pesertaId: isPeserta ? (user.peserta_id || null) : null
  };
}

async function attachPermissions(req, res, next) {
  try {
    if (req.session && req.session.user && req.session.user.role_id) {
      const permSet = await getPermissionsByRoleId(req.session.user.role_id);
      req.userPermissions = permSet;
      req.accessScope = buildAccessScope(req.session.user);
      res.locals.can = (permissionCode) => permSet.has(permissionCode);
      res.locals.accessScope = req.accessScope;
    } else {
      req.userPermissions = new Set();
      req.accessScope = buildAccessScope(null);
      res.locals.can = () => false;
      res.locals.accessScope = req.accessScope;
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

function requirePermission(permissionCode) {
  return (req, res, next) => {
    if (req.userPermissions && req.userPermissions.has(permissionCode)) {
      return next();
    }

    const isAjax =
      req.xhr ||
      (req.headers.accept && req.headers.accept.includes('application/json'));

    if (isAjax) {
      return res.status(403).json({
        success: false,
        message: `Akses ditolak: Anda tidak memiliki izin (${permissionCode}).`
      });
    }

    return res.status(403).render('errors/403', {
      title: 'Akses Ditolak (403)',
      layout: false
    });
  };
}

module.exports = {
  clearPermissionCache,
  attachPermissions,
  requirePermission,
  buildAccessScope
};