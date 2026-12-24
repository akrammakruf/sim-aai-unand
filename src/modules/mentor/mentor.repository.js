const { pool, withTransaction } = require('../../core/config/database');

async function findAllMentors({ activePeriodeId, fakultasIdFilter = null, jenisKelamin = '', statusAktif = '', search = '' }) {
  const conditions = [];
  const params = [activePeriodeId || 0, activePeriodeId || 0];

  if (fakultasIdFilter) {
    conditions.push('ps.fakultas_id = ?');
    params.push(fakultasIdFilter);
  }
  if (jenisKelamin) {
    conditions.push('m.jenis_kelamin = ?');
    params.push(jenisKelamin);
  }
  if (statusAktif !== '' && statusAktif !== undefined) {
    conditions.push('m.status_aktif = ?');
    params.push(Number(statusAktif));
  }
  if (search) {
    conditions.push('(m.nim LIKE ? OR m.nama_lengkap LIKE ? OR u.email LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT
       m.id,
       m.user_id,
       m.nim,
       m.nama_lengkap,
       m.jenis_kelamin,
       m.prodi_id,
       m.no_hp,
       m.kapasitas_maks,
       m.status_aktif,
       u.email,
       u.is_active AS user_active,
       ps.nama_prodi,
       ps.fakultas_id,
       f.kode_fakultas,
       (SELECT COUNT(*) FROM kelompok k WHERE k.mentor_id = m.id AND k.periode_id = ?) AS jumlah_kelompok,
       (SELECT COUNT(*)
        FROM anggota_kelompok ak
        JOIN kelompok k ON ak.kelompok_id = k.id
        WHERE k.mentor_id = m.id AND k.periode_id = ? AND ak.status_keanggotaan = 'aktif') AS total_binaan
     FROM mentor m
     JOIN users u ON m.user_id = u.id
     JOIN program_studi ps ON m.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     ${whereClause}
     ORDER BY m.status_aktif DESC, m.nama_lengkap ASC`,
    params
  );

  return rows;
}

async function findMentorById(mentorId) {
  const [rows] = await pool.query(
    `SELECT m.*, u.email, ps.fakultas_id
     FROM mentor m
     JOIN users u ON m.user_id = u.id
     JOIN program_studi ps ON m.prodi_id = ps.id
     WHERE m.id = ? LIMIT 1`,
    [mentorId]
  );
  return rows[0] || null;
}

async function findProdiById(prodiId) {
  const [[row]] = await pool.query(
    'SELECT id, fakultas_id, nama_prodi FROM program_studi WHERE id = ? LIMIT 1',
    [prodiId]
  );
  return row || null;
}

async function createMentorWithUser({
  nim,
  namaLengkap,
  email,
  jenisKelamin,
  prodiId,
  fakultasId,
  noHp,
  kapasitasMaks,
  passwordHash
}) {
  return withTransaction(async (conn) => {
    const [[mentorRole]] = await conn.query(
      "SELECT id FROM roles WHERE kode_role = 'mentor' LIMIT 1"
    );
    if (!mentorRole) {
      throw new Error('Role mentor belum tersedia di tabel roles.');
    }

    const [dupMentor] = await conn.query('SELECT id FROM mentor WHERE nim = ? LIMIT 1', [nim]);
    if (dupMentor.length > 0) {
      const err = new Error(`NIM ${nim} sudah terdaftar sebagai Asisten.`);
      err.isBusinessError = true;
      throw err;
    }

    const [existingUsers] = await conn.query(
      'SELECT id, email FROM users WHERE username = ? LIMIT 1',
      [nim]
    );

    let userId;
    if (existingUsers.length > 0) {
      userId = existingUsers[0].id;
      await conn.query(
        'UPDATE users SET role_id = ?, fakultas_id = COALESCE(?, fakultas_id), is_active = 1 WHERE id = ?',
        [mentorRole.id, fakultasId || null, userId]
      );
    } else {
      const [dupEmail] = await conn.query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
      if (dupEmail.length > 0) {
        const err = new Error(`Alamat email ${email} sudah digunakan oleh akun lain.`);
        err.isBusinessError = true;
        throw err;
      }

      const [userRes] = await conn.query(
        `INSERT INTO users (role_id, fakultas_id, username, email, password_hash, is_active, must_change_password)
         VALUES (?, ?, ?, ?, ?, 1, 1)`,
        [mentorRole.id, fakultasId || null, nim, email, passwordHash]
      );
      userId = userRes.insertId;
    }

    const [mentorRes] = await conn.query(
      `INSERT INTO mentor (user_id, nim, nama_lengkap, jenis_kelamin, prodi_id, no_hp, kapasitas_maks, status_aktif)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [userId, nim, namaLengkap, jenisKelamin, prodiId, noHp || null, kapasitasMaks]
    );

    return mentorRes.insertId;
  });
}

async function updateMentor(mentorId, { namaLengkap, prodiId, fakultasId, noHp, kapasitasMaks, statusAktif }) {
  return withTransaction(async (conn) => {
    const [[mentor]] = await conn.query('SELECT user_id FROM mentor WHERE id = ? LIMIT 1', [mentorId]);
    if (!mentor) return false;

    await conn.query(
      `UPDATE mentor
       SET nama_lengkap = ?, prodi_id = ?, no_hp = ?, kapasitas_maks = ?, status_aktif = ?
       WHERE id = ?`,
      [namaLengkap, prodiId, noHp || null, kapasitasMaks, statusAktif, mentorId]
    );

    await conn.query(
      'UPDATE users SET is_active = ?, fakultas_id = COALESCE(?, fakultas_id) WHERE id = ?',
      [statusAktif, fakultasId || null, mentor.user_id]
    );

    return true;
  });
}

module.exports = {
  findAllMentors,
  findMentorById,
  findProdiById,
  createMentorWithUser,
  updateMentor
};