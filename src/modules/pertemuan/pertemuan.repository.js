const { pool, withTransaction } = require('../../core/config/database');

async function getAccessibleGroups({
  periodeId,
  mentorIdFilter = null,
  pesertaIdFilter = null,
  fakultasIdFilter = null,
  dosenIdFilter = null
}) {
  const conditions = ['k.periode_id = ?'];
  const params = [periodeId];

  if (mentorIdFilter) {
    conditions.push('k.mentor_id = ?');
    params.push(mentorIdFilter);
  }
  if (dosenIdFilter) {
    conditions.push('dmp.dosen_id = ?');
    params.push(dosenIdFilter);
  }
  if (fakultasIdFilter) {
    conditions.push(`(
      ps_m.fakultas_id = ?
      OR EXISTS (
        SELECT 1
        FROM anggota_kelompok ak_f
        JOIN pendaftaran_periode pp_f ON ak_f.pendaftaran_id = pp_f.id
        JOIN mahasiswa_peserta mp_f ON pp_f.peserta_id = mp_f.id
        JOIN program_studi ps_f ON mp_f.prodi_id = ps_f.id
        WHERE ak_f.kelompok_id = k.id
          AND ak_f.status_keanggotaan = 'aktif'
          AND ps_f.fakultas_id = ?
      )
    )`);
    params.push(fakultasIdFilter, fakultasIdFilter);
  }
  if (pesertaIdFilter) {
    conditions.push(`EXISTS (
      SELECT 1 FROM anggota_kelompok ak
      JOIN pendaftaran_periode pp ON ak.pendaftaran_id = pp.id
      WHERE ak.kelompok_id = k.id
        AND ak.status_keanggotaan = 'aktif'
        AND pp.peserta_id = ?
    )`);
    params.push(pesertaIdFilter);
  }

  const [rows] = await pool.query(
    `SELECT
       k.id,
       k.nama_kelompok,
       k.kategori_gender,
       k.mentor_id,
       m.nama_lengkap AS mentor_nama,
       (SELECT COALESCE(MAX(jp.pertemuan_ke), 0) + 1 FROM jadwal_pertemuan jp WHERE jp.kelompok_id = k.id) AS next_pertemuan_ke
     FROM kelompok k
     JOIN mentor m ON k.mentor_id = m.id
     LEFT JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY k.kategori_gender ASC, k.nama_kelompok ASC`,
    params
  );

  return rows;
}

async function findPertemuanList({
  periodeId,
  mentorIdFilter = null,
  pesertaIdFilter = null,
  fakultasIdFilter = null,
  dosenIdFilter = null,
  kelompokId = '',
  statusPertemuan = ''
}) {
  const conditions = ['k.periode_id = ?'];
  const params = [periodeId];

  if (mentorIdFilter) {
    conditions.push('k.mentor_id = ?');
    params.push(mentorIdFilter);
  }
  if (dosenIdFilter) {
    conditions.push('dmp.dosen_id = ?');
    params.push(dosenIdFilter);
  }
  if (fakultasIdFilter) {
    conditions.push(`(
      ps_m.fakultas_id = ?
      OR EXISTS (
        SELECT 1
        FROM anggota_kelompok ak_f
        JOIN pendaftaran_periode pp_f ON ak_f.pendaftaran_id = pp_f.id
        JOIN mahasiswa_peserta mp_f ON pp_f.peserta_id = mp_f.id
        JOIN program_studi ps_f ON mp_f.prodi_id = ps_f.id
        WHERE ak_f.kelompok_id = k.id
          AND ak_f.status_keanggotaan = 'aktif'
          AND ps_f.fakultas_id = ?
      )
    )`);
    params.push(fakultasIdFilter, fakultasIdFilter);
  }
  if (pesertaIdFilter) {
    conditions.push(`EXISTS (
      SELECT 1 FROM anggota_kelompok ak_p
      JOIN pendaftaran_periode pp_p ON ak_p.pendaftaran_id = pp_p.id
      WHERE ak_p.kelompok_id = k.id
        AND ak_p.status_keanggotaan = 'aktif'
        AND pp_p.peserta_id = ?
    )`);
    params.push(pesertaIdFilter);
  }
  if (kelompokId) {
    conditions.push('jp.kelompok_id = ?');
    params.push(kelompokId);
  }
  if (statusPertemuan) {
    conditions.push('jp.status_pertemuan = ?');
    params.push(statusPertemuan);
  }

  const [rows] = await pool.query(
    `SELECT
       jp.id,
       jp.kelompok_id,
       jp.pertemuan_ke,
       jp.topik_materi,
       jp.tanggal,
       jp.waktu_mulai,
       jp.waktu_selesai,
       jp.lokasi,
       jp.metode,
       jp.status_pertemuan,
       k.nama_kelompok,
       k.kategori_gender,
       m.nama_lengkap AS mentor_nama,
       (SELECT COUNT(*) FROM anggota_kelompok ak WHERE ak.kelompok_id = k.id AND ak.status_keanggotaan = 'aktif') AS total_anggota,
       (SELECT COUNT(*) FROM absensi a WHERE a.jadwal_id = jp.id AND a.status_kehadiran = 'hadir') AS total_hadir,
       lk.id AS laporan_id,
       lk.status_validasi AS status_laporan
     FROM jadwal_pertemuan jp
     JOIN kelompok k ON jp.kelompok_id = k.id
     JOIN mentor m ON k.mentor_id = m.id
     LEFT JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     LEFT JOIN laporan_kegiatan lk ON lk.jadwal_id = jp.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY jp.tanggal DESC, jp.waktu_mulai DESC, jp.pertemuan_ke DESC`,
    params
  );

  return rows;
}

async function createPertemuan({
  kelompokId,
  pertemuanKe,
  topikMateri,
  tanggal,
  waktuMulai,
  waktuSelesai,
  lokasi,
  metode
}) {
  const [res] = await pool.query(
    `INSERT INTO jadwal_pertemuan
      (kelompok_id, pertemuan_ke, topik_materi, tanggal, waktu_mulai, waktu_selesai, lokasi, metode, status_pertemuan)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'terjadwal')`,
    [kelompokId, pertemuanKe, topikMateri, tanggal, waktuMulai, waktuSelesai, lokasi, metode]
  );

  const [memberUsers] = await pool.query(
    `SELECT u.id AS userId, u.email, mp.no_hp
     FROM anggota_kelompok ak
     JOIN pendaftaran_periode pp ON ak.pendaftaran_id = pp.id
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN users u ON mp.user_id = u.id
     WHERE ak.kelompok_id = ? AND ak.status_keanggotaan = 'aktif' AND u.is_active = 1`,
    [kelompokId]
  );

  return {
    pertemuanId: res.insertId,
    memberUsers
  };
}

async function findPertemuanDetailById(jadwalId) {
  const [[pertemuan]] = await pool.query(
    `SELECT
       jp.*,
       k.nama_kelompok,
       k.kategori_gender,
       k.periode_id,
       m.id AS mentor_id,
       m.nim AS mentor_nim,
       m.nama_lengkap AS mentor_nama,
       m.user_id AS mentor_user_id,
       ps_m.fakultas_id AS mentor_fakultas_id,
       dmp.dosen_id AS pembina_dosen_id,
       lk.id AS laporan_id,
       lk.status_validasi AS status_laporan
     FROM jadwal_pertemuan jp
     JOIN kelompok k ON jp.kelompok_id = k.id
     JOIN mentor m ON k.mentor_id = m.id
     LEFT JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     LEFT JOIN laporan_kegiatan lk ON lk.jadwal_id = jp.id
     WHERE jp.id = ? LIMIT 1`,
    [jadwalId]
  );

  if (!pertemuan) return null;

  const [daftarAbsensi] = await pool.query(
    `SELECT
       ak.id AS anggota_id,
       pp.id AS pendaftaran_id,
       mp.id AS peserta_id,
       mp.nim,
       mp.nama_lengkap,
       ps.fakultas_id,
       ps.nama_prodi,
       f.kode_fakultas,
       a.id AS absensi_id,
       COALESCE(a.status_kehadiran, 'belum') AS status_kehadiran,
       COALESCE(a.catatan, '') AS catatan,
       a.waktu_catat
     FROM anggota_kelompok ak
     JOIN pendaftaran_periode pp ON ak.pendaftaran_id = pp.id
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     LEFT JOIN absensi a ON a.jadwal_id = ? AND a.pendaftaran_id = pp.id
     WHERE ak.kelompok_id = ? AND ak.status_keanggotaan = 'aktif'
     ORDER BY mp.nama_lengkap ASC`,
    [jadwalId, pertemuan.kelompok_id]
  );

  return { pertemuan, daftarAbsensi };
}

async function updatePertemuanStatus(jadwalId, statusPertemuan) {
  await pool.query(
    'UPDATE jadwal_pertemuan SET status_pertemuan = ? WHERE id = ?',
    [statusPertemuan, jadwalId]
  );
}

async function upsertSingleAbsensi({ jadwalId, pendaftaranId, statusKehadiran, catatan }) {
  return withTransaction(async (conn) => {
    const [[validMember]] = await conn.query(
      `SELECT ak.id
       FROM anggota_kelompok ak
       JOIN jadwal_pertemuan jp ON jp.kelompok_id = ak.kelompok_id
       WHERE jp.id = ? AND ak.pendaftaran_id = ? AND ak.status_keanggotaan = 'aktif'
       LIMIT 1`,
      [jadwalId, pendaftaranId]
    );

    if (!validMember) {
      const err = new Error('Anggota kelompok tidak valid untuk pertemuan ini.');
      err.isBusinessError = true;
      throw err;
    }

    await conn.query(
      `INSERT INTO absensi (jadwal_id, pendaftaran_id, status_kehadiran, catatan)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         status_kehadiran = VALUES(status_kehadiran),
         catatan = VALUES(catatan)`,
      [jadwalId, pendaftaranId, statusKehadiran, catatan || null]
    );

    await conn.query(
      `UPDATE jadwal_pertemuan
       SET status_pertemuan = 'terlaksana'
       WHERE id = ? AND status_pertemuan = 'terjadwal'`,
      [jadwalId]
    );

    const [[summary]] = await conn.query(
      `SELECT
         (SELECT COUNT(*) FROM anggota_kelompok ak
          JOIN jadwal_pertemuan jp ON jp.kelompok_id = ak.kelompok_id
          WHERE jp.id = ? AND ak.status_keanggotaan = 'aktif') AS total,
         SUM(CASE WHEN status_kehadiran = 'hadir' THEN 1 ELSE 0 END) AS hadir,
         SUM(CASE WHEN status_kehadiran = 'izin' THEN 1 ELSE 0 END) AS izin,
         SUM(CASE WHEN status_kehadiran = 'sakit' THEN 1 ELSE 0 END) AS sakit,
         SUM(CASE WHEN status_kehadiran = 'alpa' THEN 1 ELSE 0 END) AS alpa
       FROM absensi
       WHERE jadwal_id = ?`,
      [jadwalId, jadwalId]
    );

    return {
      total: Number(summary.total) || 0,
      hadir: Number(summary.hadir) || 0,
      izin: Number(summary.izin) || 0,
      sakit: Number(summary.sakit) || 0,
      alpa: Number(summary.alpa) || 0
    };
  });
}

async function markAllHadirTransaction({ jadwalId }) {
  return withTransaction(async (conn) => {
    const [members] = await conn.query(
      `SELECT ak.pendaftaran_id
       FROM anggota_kelompok ak
       JOIN jadwal_pertemuan jp ON jp.kelompok_id = ak.kelompok_id
       WHERE jp.id = ? AND ak.status_keanggotaan = 'aktif'`,
      [jadwalId]
    );

    for (const m of members) {
      await conn.query(
        `INSERT INTO absensi (jadwal_id, pendaftaran_id, status_kehadiran, catatan)
         VALUES (?, ?, 'hadir', NULL)
         ON DUPLICATE KEY UPDATE
           status_kehadiran = 'hadir'`,
        [jadwalId, m.pendaftaran_id]
      );
    }

    await conn.query(
      `UPDATE jadwal_pertemuan
       SET status_pertemuan = 'terlaksana'
       WHERE id = ? AND status_pertemuan = 'terjadwal'`,
      [jadwalId]
    );

    return {
      total: members.length,
      hadir: members.length,
      izin: 0,
      sakit: 0,
      alpa: 0
    };
  });
}

module.exports = {
  getAccessibleGroups,
  findPertemuanList,
  createPertemuan,
  findPertemuanDetailById,
  updatePertemuanStatus,
  upsertSingleAbsensi,
  markAllHadirTransaction
};