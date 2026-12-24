const { pool } = require('../../core/config/database');

async function getUnreportedPertemuan({
  periodeId,
  mentorIdFilter = null,
  fakultasIdFilter = null,
  dosenIdFilter = null
}) {
  const conditions = ['k.periode_id = ?', 'lk.id IS NULL', "jp.status_pertemuan != 'dibatalkan'"];
  const params = [periodeId];

  if (mentorIdFilter) {
    conditions.push('k.mentor_id = ?');
    params.push(mentorIdFilter);
  }
  if (fakultasIdFilter) {
    conditions.push('COALESCE(ps_k.fakultas_id, ps_m.fakultas_id) = ?');
    params.push(fakultasIdFilter);
  }
  if (dosenIdFilter) {
    conditions.push('dmp.dosen_id = ?');
    params.push(dosenIdFilter);
  }

  const [rows] = await pool.query(
    `SELECT
       jp.id,
       jp.pertemuan_ke,
       jp.topik_materi,
       jp.tanggal,
       k.nama_kelompok,
       k.kategori_gender,
       m.id AS mentor_id,
       m.nama_lengkap AS mentor_nama
     FROM jadwal_pertemuan jp
     JOIN kelompok k ON jp.kelompok_id = k.id
     JOIN mentor m ON k.mentor_id = m.id
     JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     LEFT JOIN laporan_kegiatan lk ON lk.jadwal_id = jp.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY jp.tanggal DESC, jp.pertemuan_ke DESC`,
    params
  );

  return rows;
}

async function findLaporanList({
  periodeId,
  mentorIdFilter = null,
  fakultasIdFilter = null,
  dosenIdFilter = null,
  statusValidasi = '',
  search = ''
}) {
  const conditions = ['k.periode_id = ?'];
  const params = [periodeId];

  if (mentorIdFilter) {
    conditions.push('k.mentor_id = ?');
    params.push(mentorIdFilter);
  }
  if (fakultasIdFilter) {
    conditions.push('COALESCE(ps_k.fakultas_id, ps_m.fakultas_id) = ?');
    params.push(fakultasIdFilter);
  }
  if (dosenIdFilter) {
    conditions.push('dmp.dosen_id = ?');
    params.push(dosenIdFilter);
  }
  if (statusValidasi) {
    conditions.push('lk.status_validasi = ?');
    params.push(statusValidasi);
  }
  if (search) {
    conditions.push('(k.nama_kelompok LIKE ? OR m.nama_lengkap LIKE ? OR jp.topik_materi LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const [rows] = await pool.query(
    `SELECT
       lk.id,
       lk.jadwal_id,
       lk.mentor_id,
       lk.ringkasan_materi,
       lk.kendala,
       lk.is_terlambat,
       lk.status_validasi,
       lk.catatan_pengurus,
       lk.created_at,
       jp.pertemuan_ke,
       jp.topik_materi,
       jp.tanggal,
       k.nama_kelompok,
       k.kategori_gender,
       f.kode_fakultas,
       m.nama_lengkap AS mentor_nama,
       (SELECT COUNT(*) FROM anggota_kelompok ak WHERE ak.kelompok_id = k.id AND ak.status_keanggotaan = 'aktif') AS total_anggota,
       (SELECT COUNT(*) FROM absensi a WHERE a.jadwal_id = jp.id AND a.status_kehadiran = 'hadir') AS total_hadir
     FROM laporan_kegiatan lk
     JOIN jadwal_pertemuan jp ON lk.jadwal_id = jp.id
     JOIN kelompok k ON jp.kelompok_id = k.id
     JOIN mentor m ON lk.mentor_id = m.id
     JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
     LEFT JOIN fakultas f ON COALESCE(ps_k.fakultas_id, ps_m.fakultas_id) = f.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY
       CASE WHEN lk.status_validasi = 'menunggu' THEN 0 ELSE 1 END ASC,
       lk.created_at DESC`,
    params
  );

  return rows;
}

async function findLaporanDetailById(laporanId) {
  const [[laporan]] = await pool.query(
    `SELECT
       lk.*,
       jp.pertemuan_ke,
       jp.topik_materi,
       jp.tanggal,
       jp.waktu_mulai,
       jp.waktu_selesai,
       jp.lokasi,
       jp.metode,
       k.id AS kelompok_id,
       k.nama_kelompok,
       k.kategori_gender,
       COALESCE(ps_k.fakultas_id, ps_m.fakultas_id) AS fakultas_id,
       dmp.dosen_id AS pembina_dosen_id,
       m.nim AS mentor_nim,
       m.nama_lengkap AS mentor_nama,
       m.no_hp AS mentor_hp,
       m.user_id AS mentor_user_id,
       u_mentor.email AS mentor_email,
       (SELECT COUNT(*) FROM anggota_kelompok ak WHERE ak.kelompok_id = k.id AND ak.status_keanggotaan = 'aktif') AS total_anggota,
       (SELECT COUNT(*) FROM absensi a WHERE a.jadwal_id = jp.id AND a.status_kehadiran = 'hadir') AS total_hadir
     FROM laporan_kegiatan lk
     JOIN jadwal_pertemuan jp ON lk.jadwal_id = jp.id
     JOIN kelompok k ON jp.kelompok_id = k.id
     JOIN mentor m ON lk.mentor_id = m.id
     JOIN users u_mentor ON m.user_id = u_mentor.id
     JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     WHERE lk.id = ? LIMIT 1`,
    [laporanId]
  );

  return laporan || null;
}

async function getLaporanNotificationRecipients(jadwalId) {
  const [rows] = await pool.query(
    `SELECT DISTINCT u.id AS userId, u.email, d.no_hp
     FROM jadwal_pertemuan jp
     JOIN kelompok k ON jp.kelompok_id = k.id
     JOIN mentor m ON k.mentor_id = m.id
     JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     LEFT JOIN dosen d ON dmp.dosen_id = d.id
     JOIN users u ON u.is_active = 1
     JOIN roles r ON u.role_id = r.id
     WHERE jp.id = ?
       AND (
         r.kode_role IN ('admin', 'pengurus')
         OR (r.kode_role = 'admin_fakultas' AND u.fakultas_id = COALESCE(ps_k.fakultas_id, ps_m.fakultas_id))
         OR (u.id = d.user_id)
       )`,
    [jadwalId]
  );
  return rows;
}

async function upsertLaporanKegiatan({ jadwalId, mentorId, ringkasanMateri, kendala, isTerlambat }) {
  const [[existing]] = await pool.query(
    'SELECT id FROM laporan_kegiatan WHERE jadwal_id = ? LIMIT 1',
    [jadwalId]
  );

  if (existing) {
    await pool.query(
      `UPDATE laporan_kegiatan
       SET ringkasan_materi = ?,
           kendala = ?,
           is_terlambat = ?,
           status_validasi = 'menunggu'
       WHERE id = ?`,
      [ringkasanMateri, kendala || null, isTerlambat, existing.id]
    );
    return existing.id;
  }

  const [res] = await pool.query(
    `INSERT INTO laporan_kegiatan
      (jadwal_id, mentor_id, ringkasan_materi, kendala, is_terlambat, status_validasi)
     VALUES (?, ?, ?, ?, ?, 'menunggu')`,
    [jadwalId, mentorId, ringkasanMateri, kendala || null, isTerlambat]
  );

  await pool.query(
    `UPDATE jadwal_pertemuan
     SET status_pertemuan = 'terlaksana'
     WHERE id = ? AND status_pertemuan = 'terjadwal'`,
    [jadwalId]
  );

  return res.insertId;
}

async function validateLaporanById({ laporanId, statusValidasi, catatanPengurus }) {
  await pool.query(
    `UPDATE laporan_kegiatan
     SET status_validasi = ?,
         catatan_pengurus = ?
     WHERE id = ?`,
    [statusValidasi, catatanPengurus || null, laporanId]
  );
}

module.exports = {
  getUnreportedPertemuan,
  findLaporanList,
  findLaporanDetailById,
  getLaporanNotificationRecipients,
  upsertLaporanKegiatan,
  validateLaporanById
};