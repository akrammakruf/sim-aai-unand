const { pool, withTransaction } = require('../../core/config/database');

async function getActivePeriode() {
  const [rows] = await pool.query(
    "SELECT id, tahun_ajaran, semester, status, batas_hari_laporan FROM periode_akademik WHERE status = 'aktif' LIMIT 1"
  );
  return rows[0] || null;
}

async function findAllPeriode() {
  const [rows] = await pool.query(
    `SELECT
       pa.id,
       pa.tahun_ajaran,
       pa.semester,
       pa.status,
       pa.batas_hari_laporan,
       pa.created_at,
       TIMESTAMPDIFF(MONTH, pa.created_at, NOW()) AS usia_bulan,
       (SELECT COUNT(*) FROM pendaftaran_periode pp WHERE pp.periode_id = pa.id) AS total_peserta,
       (SELECT COUNT(*) FROM kelompok k WHERE k.periode_id = pa.id) AS total_kelompok,
       (SELECT COUNT(*)
        FROM absensi a
        JOIN jadwal_pertemuan jp ON a.jadwal_id = jp.id
        JOIN kelompok k ON jp.kelompok_id = k.id
        WHERE k.periode_id = pa.id) AS total_absensi_aktif
     FROM periode_akademik pa
     ORDER BY pa.id DESC`
  );
  return rows;
}

async function findPeriodeById(id) {
  const [rows] = await pool.query('SELECT * FROM periode_akademik WHERE id = ? LIMIT 1', [id]);
  return rows[0] || null;
}

async function createPeriode({ tahunAjaran, semester, batasHariLaporan }) {
  const [res] = await pool.query(
    `INSERT INTO periode_akademik (tahun_ajaran, semester, status, batas_hari_laporan)
     VALUES (?, ?, 'persiapan', ?)`,
    [tahunAjaran, semester, batasHariLaporan]
  );
  return res.insertId;
}

/**
 * Mengaktifkan satu periode secara atomik:
 * - Periode 'aktif' sebelumnya otomatis menjadi 'selesai'
 * - Akun peserta dari periode yang selesai (yang tidak aktif di periode baru & bukan mentor) dinonaktifkan
 * - Akun peserta pada periode yang baru diaktifkan dipastikan aktif
 */
async function activatePeriodeAtomically(targetPeriodeId) {
  return withTransaction(async (conn) => {
    const [prevActiveRows] = await conn.query(
      "SELECT id FROM periode_akademik WHERE status = 'aktif' AND id != ?",
      [targetPeriodeId]
    );

    await conn.query(
      "UPDATE periode_akademik SET status = 'selesai' WHERE status = 'aktif' AND id != ?",
      [targetPeriodeId]
    );

    await conn.query(
      "UPDATE periode_akademik SET status = 'aktif' WHERE id = ?",
      [targetPeriodeId]
    );

    // Aktifkan kembali akun peserta yang terdaftar pada periode baru
    await conn.query(
      `UPDATE users u
       JOIN mahasiswa_peserta mp ON mp.user_id = u.id
       JOIN pendaftaran_periode pp ON pp.peserta_id = mp.id
       SET u.is_active = 1
       WHERE pp.periode_id = ?`,
      [targetPeriodeId]
    );

    // Nonaktifkan akun peserta alumni dari periode yang baru ditutup (kecuali yang mengulang di periode aktif atau menjabat mentor)
    let deactivatedCount = 0;
    for (const prev of prevActiveRows) {
      const [deactRes] = await conn.query(
        `UPDATE users u
         JOIN roles r ON u.role_id = r.id
         JOIN mahasiswa_peserta mp ON mp.user_id = u.id
         JOIN pendaftaran_periode pp ON pp.peserta_id = mp.id
         LEFT JOIN mentor m ON m.user_id = u.id AND m.status_aktif = 1
         SET u.is_active = 0
         WHERE pp.periode_id = ?
           AND r.kode_role = 'peserta'
           AND m.id IS NULL
           AND NOT EXISTS (
             SELECT 1
             FROM pendaftaran_periode pp2
             JOIN periode_akademik pa2 ON pp2.periode_id = pa2.id
             WHERE pp2.peserta_id = mp.id
               AND pa2.status IN ('aktif', 'persiapan')
           )`,
        [prev.id]
      );
      deactivatedCount += deactRes.affectedRows || 0;
    }

    return { deactivatedCount };
  });
}

async function closePeriode(periodeId) {
  return withTransaction(async (conn) => {
    await conn.query("UPDATE periode_akademik SET status = 'selesai' WHERE id = ?", [periodeId]);

    const [deactRes] = await conn.query(
      `UPDATE users u
       JOIN roles r ON u.role_id = r.id
       JOIN mahasiswa_peserta mp ON mp.user_id = u.id
       JOIN pendaftaran_periode pp ON pp.peserta_id = mp.id
       LEFT JOIN mentor m ON m.user_id = u.id AND m.status_aktif = 1
       SET u.is_active = 0
       WHERE pp.periode_id = ?
         AND r.kode_role = 'peserta'
         AND m.id IS NULL
         AND NOT EXISTS (
           SELECT 1
           FROM pendaftaran_periode pp2
           JOIN periode_akademik pa2 ON pp2.periode_id = pa2.id
           WHERE pp2.peserta_id = mp.id
             AND pa2.status IN ('aktif', 'persiapan')
         )`,
      [periodeId]
    );

    return { deactivatedCount: deactRes.affectedRows || 0 };
  });
}

async function getAllFakultasWithProdi() {
  const [fakultas] = await pool.query(
    'SELECT id, kode_fakultas, nama_fakultas FROM fakultas ORDER BY nama_fakultas ASC'
  );
  const [prodi] = await pool.query(
    `SELECT ps.id, ps.fakultas_id, ps.nama_prodi, f.kode_fakultas, f.nama_fakultas
     FROM program_studi ps
     JOIN fakultas f ON ps.fakultas_id = f.id
     ORDER BY f.nama_fakultas ASC, ps.nama_prodi ASC`
  );
  return { fakultas, prodi };
}

async function createFakultas({ kodeFakultas, namaFakultas }) {
  const [res] = await pool.query(
    'INSERT INTO fakultas (kode_fakultas, nama_fakultas) VALUES (?, ?)',
    [kodeFakultas.toUpperCase(), namaFakultas]
  );
  return res.insertId;
}

async function createProdi({ fakultasId, namaProdi }) {
  const [res] = await pool.query(
    'INSERT INTO program_studi (fakultas_id, nama_prodi) VALUES (?, ?)',
    [fakultasId, namaProdi]
  );
  return res.insertId;
}

module.exports = {
  getActivePeriode,
  findAllPeriode,
  findPeriodeById,
  createPeriode,
  activatePeriodeAtomically,
  closePeriode,
  getAllFakultasWithProdi,
  createFakultas,
  createProdi
};