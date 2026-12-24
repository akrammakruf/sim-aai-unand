const { pool, withTransaction } = require('../../core/config/database');

async function getAllRoles() {
  const [rows] = await pool.query(
    'SELECT id, kode_role, nama_role, deskripsi FROM roles ORDER BY id ASC'
  );
  return rows;
}

async function getAllPermissions() {
  const [rows] = await pool.query(
    'SELECT id, kode_permission, modul, deskripsi FROM permissions ORDER BY modul ASC, id ASC'
  );
  return rows;
}

async function getAllRolePermissions() {
  const [rows] = await pool.query(
    'SELECT role_id, permission_id FROM role_permissions'
  );
  return rows;
}

async function getAllFakultas() {
  const [rows] = await pool.query(
    'SELECT id, kode_fakultas, nama_fakultas FROM fakultas ORDER BY kode_fakultas ASC'
  );
  return rows;
}

async function getAllPembinaUsers() {
  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.email, u.fakultas_id, f.kode_fakultas
     FROM users u
     JOIN roles r ON u.role_id = r.id
     LEFT JOIN fakultas f ON u.fakultas_id = f.id
     WHERE r.kode_role IN ('pembina', 'dosen') AND u.is_active = 1
     ORDER BY u.username ASC`
  );
  return rows;
}

async function getUsersWithRoles(search, roleFilter = '') {
  const conditions = [];
  const params = [];

  if (search) {
    conditions.push('(u.username LIKE ? OR u.email LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  if (roleFilter) {
    conditions.push('r.kode_role = ?');
    params.push(roleFilter);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT
       u.id,
       u.username,
       u.email,
       u.is_active,
       u.role_id,
       u.fakultas_id,
       u.pembina_id,
       u.last_login_at,
       r.kode_role,
       r.nama_role,
       f.kode_fakultas,
       f.nama_fakultas,
       up.username AS pembina_username
     FROM users u
     JOIN roles r ON u.role_id = r.id
     LEFT JOIN fakultas f ON u.fakultas_id = f.id
     LEFT JOIN users up ON u.pembina_id = up.id
     ${whereClause}
     ORDER BY r.id ASC, u.username ASC
     LIMIT 150`,
    params
  );

  return rows;
}

async function syncRolePermissionsMatrix(validPairs) {
  return withTransaction(async (conn) => {
    await conn.query('DELETE FROM role_permissions');

    if (validPairs.length > 0) {
      const placeholders = validPairs.map(() => '(?, ?)').join(', ');
      const flatValues = validPairs.flatMap((p) => [p.roleId, p.permissionId]);
      await conn.query(
        `INSERT INTO role_permissions (role_id, permission_id) VALUES ${placeholders}`,
        flatValues
      );
    }
  });
}

async function updateUserRoleAndScope(userId, { newRoleId, fakultasId, pembinaId }) {
  return withTransaction(async (conn) => {
    const [res] = await conn.query(
      'UPDATE users SET role_id = ?, fakultas_id = ?, pembina_id = ? WHERE id = ?',
      [newRoleId, fakultasId || null, pembinaId || null, userId]
    );

    // Sinkronkan pembina_id pada tabel mentor jika akun ini adalah Asisten (mentor)
    await conn.query(
      'UPDATE mentor SET pembina_id = ? WHERE user_id = ?',
      [pembinaId || null, userId]
    );

    return res.affectedRows > 0;
  });
}

async function createStaffUser({ roleId, fakultasId, pembinaId, username, email, passwordHash }) {
  const [res] = await pool.query(
    `INSERT INTO users (role_id, fakultas_id, pembina_id, username, email, password_hash, is_active, must_change_password)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0)`,
    [roleId, fakultasId || null, pembinaId || null, username, email, passwordHash]
  );
  return res.insertId;
}

module.exports = {
  getAllRoles,
  getAllPermissions,
  getAllRolePermissions,
  getAllFakultas,
  getAllPembinaUsers,
  getUsersWithRoles,
  syncRolePermissionsMatrix,
  updateUserRoleAndScope,
  createStaffUser
};