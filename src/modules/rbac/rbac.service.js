let bcrypt;
try {
  bcrypt = require('bcryptjs');
} catch (e) {
  bcrypt = require('bcrypt');
}

const rbacRepository = require('./rbac.repository');

async function getRbacMatrixData(query) {
  const search = String(query.search || '').trim();
  const roleFilter = String(query.role || '').trim();

  const [roles, permissions, rolePermissions, users, fakultasList, pembinaList] = await Promise.all([
    rbacRepository.getAllRoles(),
    rbacRepository.getAllPermissions(),
    rbacRepository.getAllRolePermissions(),
    rbacRepository.getUsersWithRoles(search, roleFilter),
    rbacRepository.getAllFakultas(),
    rbacRepository.getAllPembinaUsers()
  ]);

  const assignedSet = new Set(
    rolePermissions.map((rp) => `${rp.role_id}:${rp.permission_id}`)
  );

  const groupedByModul = {};
  for (const perm of permissions) {
    if (!groupedByModul[perm.modul]) {
      groupedByModul[perm.modul] = [];
    }
    groupedByModul[perm.modul].push(perm);
  }

  return {
    roles,
    permissions,
    groupedByModul,
    assignedSet,
    users,
    fakultasList,
    pembinaList,
    search,
    roleFilter
  };
}

async function saveMatrixChanges(body) {
  const [roles, permissions] = await Promise.all([
    rbacRepository.getAllRoles(),
    rbacRepository.getAllPermissions()
  ]);

  const roleMap = new Map(roles.map((r) => [Number(r.id), r]));
  const permMap = new Map(permissions.map((p) => [Number(p.id), p]));

  const rawPairs = body.rp_pairs
    ? (Array.isArray(body.rp_pairs) ? body.rp_pairs : [body.rp_pairs])
    : [];

  const validPairs = [];
  const seen = new Set();

  for (const item of rawPairs) {
    const [roleIdStr, permIdStr] = String(item).split(':');
    const roleId = parseInt(roleIdStr, 10);
    const permissionId = parseInt(permIdStr, 10);

    if (!roleMap.has(roleId) || !permMap.has(permissionId)) continue;

    const key = `${roleId}:${permissionId}`;
    if (!seen.has(key)) {
      seen.add(key);
      validPairs.push({ roleId, permissionId });
    }
  }

  // Anti-Lockout Guard: Admin Universitas (pengurus) selalu mempertahankan akses RBAC & Dashboard
  const pengurusRole = roles.find((r) => r.kode_role === 'pengurus');
  if (pengurusRole) {
    const protectedPerms = permissions.filter(
      (p) =>
        p.modul === 'rbac' ||
        p.kode_permission.startsWith('rbac.') ||
        p.kode_permission === 'dashboard.view'
    );
    for (const pp of protectedPerms) {
      const key = `${pengurusRole.id}:${pp.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        validPairs.push({ roleId: pengurusRole.id, permissionId: pp.id });
      }
    }
  }

  await rbacRepository.syncRolePermissionsMatrix(validPairs);

  return {
    success: true,
    totalRules: validPairs.length
  };
}

async function assignUserRole(targetUserId, payload, currentAdminUser) {
  const uid = parseInt(targetUserId, 10);
  const rid = parseInt(payload.role_id, 10);
  const fakultasId = payload.fakultas_id ? parseInt(payload.fakultas_id, 10) : null;
  const pembinaId = payload.pembina_id ? parseInt(payload.pembina_id, 10) : null;

  if (!uid || !rid) {
    return { success: false, message: 'Parameter pengguna atau role tidak valid.' };
  }
  if (currentAdminUser && uid === Number(currentAdminUser.id)) {
    return { success: false, message: 'Demi keamanan akses, Anda tidak dapat mengubah role akun Anda sendiri.' };
  }
  if (pembinaId && pembinaId === uid) {
    return { success: false, message: 'Pengguna tidak dapat ditetapkan sebagai pembina bagi dirinya sendiri.' };
  }

  const roles = await rbacRepository.getAllRoles();
  const targetRole = roles.find((r) => Number(r.id) === rid);
  if (!targetRole) {
    return { success: false, message: 'Role tujuan tidak ditemukan.' };
  }

  if (targetRole.kode_role === 'admin_fakultas' && !fakultasId) {
    return {
      success: false,
      message: 'Akun Admin Fakultas wajib memilih Fakultas yang menjadi lingkup tanggung jawabnya.'
    };
  }

  const updated = await rbacRepository.updateUserRoleAndScope(uid, {
    newRoleId: rid,
    fakultasId,
    pembinaId
  });

  if (!updated) {
    return { success: false, message: 'Akun pengguna tidak ditemukan.' };
  }

  return {
    success: true,
    namaRole: targetRole.nama_role
  };
}

async function createStaffAccount(payload) {
  const roleId = parseInt(payload.role_id, 10);
  const fakultasId = payload.fakultas_id ? parseInt(payload.fakultas_id, 10) : null;
  const pembinaId = payload.pembina_id ? parseInt(payload.pembina_id, 10) : null;
  const username = String(payload.username || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const password = String(payload.password || '');

  if (!roleId || !username || !email || password.length < 6) {
    return {
      success: false,
      message: 'Role, Username/NIP, Email, dan Kata Sandi (minimal 6 karakter) wajib diisi.'
    };
  }

  const roles = await rbacRepository.getAllRoles();
  const targetRole = roles.find((r) => Number(r.id) === roleId);
  if (!targetRole) {
    return { success: false, message: 'Role tidak valid.' };
  }

  if (targetRole.kode_role === 'admin_fakultas' && !fakultasId) {
    return {
      success: false,
      message: 'Admin Fakultas wajib terikat pada salah satu Fakultas.'
    };
  }

  const passwordHash = await bcrypt.hash(password, 10);

  try {
    const newId = await rbacRepository.createStaffUser({
      roleId,
      fakultasId,
      pembinaId,
      username,
      email,
      passwordHash
    });
    return { success: true, newId, username, namaRole: targetRole.nama_role };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return { success: false, message: 'Username atau email tersebut sudah terdaftar di sistem.' };
    }
    throw err;
  }
}

module.exports = {
  getRbacMatrixData,
  saveMatrixChanges,
  assignUserRole,
  createStaffAccount
};