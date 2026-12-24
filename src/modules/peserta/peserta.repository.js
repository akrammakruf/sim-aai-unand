const { pool, withTransaction } = require('../../core/config/database');

async function getStatsByPeriode(periodeId, fakultasIdFilter = null) {
  const params = [periodeId];
  let fakWhere = '';
  if (fakultasIdFilter) {
    fakWhere = 'AND ps.fakultas_id = ?';
    params.push(fakultasIdFilter);
  }

  const [[stats]] = await pool.query(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN pp.status_verifikasi = 'terverifikasi' THEN 1 ELSE 0 END) AS terverifikasi,
       SUM(CASE WHEN pp.status_verifikasi = 'pending' THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN pp.status_verifikasi = 'ditolak' THEN 1 ELSE 0 END) AS ditolak
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     WHERE pp.periode_id = ? ${fakWhere}`,
    params
  );

  return {
    total: Number(stats.total) || 0,
    terverifikasi: Number(stats.terverifikasi) || 0,
    pending: Number(stats.pending) || 0,
    ditolak: Number(stats.ditolak) || 0
  };
}

async function findPaginatedPeserta({ periodeId, statusVerifikasi, jenisKelamin, fakultasId, search, limit, offset }) {
  const conditions = ['pp.periode_id = ?'];
  const params = [periodeId];

  if (statusVerifikasi) {
    conditions.push('pp.status_verifikasi = ?');
    params.push(statusVerifikasi);
  }
  if (jenisKelamin) {
    conditions.push('mp.jenis_kelamin = ?');
    params.push(jenisKelamin);
  }
  if (fakultasId) {
    conditions.push('f.id = ?');
    params.push(fakultasId);
  }
  if (search) {
    conditions.push('(mp.nim LIKE ? OR mp.nama_lengkap LIKE ? OR u.email LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN users u ON mp.user_id = u.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     ${whereClause}`,
    params
  );

  const [rows] = await pool.query(
    `SELECT
       pp.id AS pendaftaran_id,
       pp.status_verifikasi,
       pp.status_kelulusan,
       pp.created_at AS tanggal_daftar,
       mp.id AS peserta_id,
       mp.nim,
       mp.nama_lengkap,
       mp.jenis_kelamin,
       mp.angkatan,
       mp.no_hp,
       u.email,
       u.is_active,
       ps.nama_prodi,
       f.kode_fakultas,
       k.nama_kelompok
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN users u ON mp.user_id = u.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
     LEFT JOIN kelompok k ON ak.kelompok_id = k.id
     ${whereClause}
     ORDER BY
       CASE WHEN pp.status_verifikasi = 'pending' THEN 0 ELSE 1 END ASC,
       mp.nim ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { rows, total };
}

async function findPendaftaranDetailById(pendaftaranId) {
  const [rows] = await pool.query(
    `SELECT
       pp.id AS pendaftaran_id,
       pp.periode_id,
       pp.status_verifikasi,
       mp.id AS peserta_id,
       mp.nim,
       mp.nama_lengkap,
       mp.no_hp,
       ps.fakultas_id,
       f.kode_fakultas,
       u.id AS user_id,
       u.email
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     JOIN users u ON mp.user_id = u.id
     WHERE pp.id = ?
     LIMIT 1`,
    [pendaftaranId]
  );
  return rows[0] || null;
}

async function updateVerificationStatus(pendaftaranId, statusVerifikasi) {
  await pool.query(
    'UPDATE pendaftaran_periode SET status_verifikasi = ? WHERE id = ?',
    [statusVerifikasi, pendaftaranId]
  );
}

async function bulkVerifyPendingByPeriode(periodeId, fakultasIdFilter = null) {
  const params = [periodeId];
  let fakWhere = '';
  if (fakultasIdFilter) {
    fakWhere = 'AND ps.fakultas_id = ?';
    params.push(fakultasIdFilter);
  }

  const [pendingUsers] = await pool.query(
    `SELECT u.id AS userId, u.email, mp.no_hp
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN users u ON mp.user_id = u.id
     WHERE pp.periode_id = ? AND pp.status_verifikasi = 'pending' ${fakWhere}`,
    params
  );

  const [res] = await pool.query(
    `UPDATE pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     SET pp.status_verifikasi = 'terverifikasi'
     WHERE pp.periode_id = ? AND pp.status_verifikasi = 'pending' ${fakWhere}`,
    params
  );

  return {
    updatedCount: res.affectedRows || 0,
    verifiedUsers: pendingUsers
  };
}

async function getExistingLookupMaps(periodeId) {
  const [pesertaRows] = await pool.query(
    `SELECT mp.id AS peserta_id, mp.user_id, mp.nim, u.email
     FROM mahasiswa_peserta mp
     JOIN users u ON mp.user_id = u.id`
  );
  const [userRows] = await pool.query('SELECT id, username, email FROM users');
  const [registeredRows] = await pool.query(
    'SELECT peserta_id FROM pendaftaran_periode WHERE periode_id = ?',
    [periodeId]
  );

  const pesertaByNim = new Map();
  pesertaRows.forEach((p) => pesertaByNim.set(p.nim.toUpperCase(), p));

  const userByEmail = new Map();
  const userByUsername = new Map();
  userRows.forEach((u) => {
    userByEmail.set(u.email.toLowerCase(), u);
    userByUsername.set(u.username.toUpperCase(), u);
  });

  const registeredPesertaIds = new Set(registeredRows.map((r) => r.peserta_id));

  return { pesertaByNim, userByEmail, userByUsername, registeredPesertaIds };
}

async function commitBulkImport(periodeId, validRows) {
  return withTransaction(async (conn) => {
    const [[roleRow]] = await conn.query(
      "SELECT id FROM roles WHERE kode_role = 'peserta' LIMIT 1"
    );
    if (!roleRow) {
      throw new Error('Role peserta tidak ditemukan di database.');
    }

    let createdNewCount = 0;
    let retakeCount = 0;

    for (const row of validRows) {
      if (row.mode === 'new') {
        const [userRes] = await conn.query(
          `INSERT INTO users (role_id, fakultas_id, username, email, password_hash, is_active, must_change_password)
           VALUES (?, ?, ?, ?, ?, 1, 1)`,
          [roleRow.id, row.fakultas_id || null, row.nim, row.email, row.passwordHash]
        );

        const [pesertaRes] = await conn.query(
          `INSERT INTO mahasiswa_peserta (user_id, nim, nama_lengkap, jenis_kelamin, prodi_id, angkatan, no_hp)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [userRes.insertId, row.nim, row.nama_lengkap, row.jenis_kelamin, row.prodi_id, row.angkatan, row.no_hp || null]
        );

        await conn.query(
          `INSERT INTO pendaftaran_periode (peserta_id, periode_id, status_verifikasi, status_kelulusan)
           VALUES (?, ?, 'terverifikasi', 'berjalan')`,
          [pesertaRes.insertId, periodeId]
        );

        createdNewCount += 1;
      } else if (row.mode === 'retake') {
        await conn.query(
          'UPDATE users SET is_active = 1, fakultas_id = COALESCE(?, fakultas_id) WHERE id = ?',
          [row.fakultas_id || null, row.existingUserId]
        );

        await conn.query(
          `UPDATE mahasiswa_peserta
           SET nama_lengkap = ?, jenis_kelamin = ?, prodi_id = ?, angkatan = ?, no_hp = COALESCE(?, no_hp)
           WHERE id = ?`,
          [row.nama_lengkap, row.jenis_kelamin, row.prodi_id, row.angkatan, row.no_hp || null, row.existingPesertaId]
        );

        await conn.query(
          `INSERT IGNORE INTO pendaftaran_periode (peserta_id, periode_id, status_verifikasi, status_kelulusan)
           VALUES (?, ?, 'terverifikasi', 'berjalan')`,
          [row.existingPesertaId, periodeId]
        );

        retakeCount += 1;
      }
    }

    return { createdNewCount, retakeCount };
  });
}

async function getActivePengurusRecipients() {
  const [rows] = await pool.query(
    `SELECT u.id AS userId, u.email
     FROM users u
     JOIN roles r ON u.role_id = r.id
     WHERE r.kode_role = 'pengurus' AND u.is_active = 1`
  );
  return rows;
}

module.exports = {
  getStatsByPeriode,
  findPaginatedPeserta,
  findPendaftaranDetailById,
  updateVerificationStatus,
  bulkVerifyPendingByPeriode,
  getExistingLookupMaps,
  commitBulkImport,
  getActivePengurusRecipients
};