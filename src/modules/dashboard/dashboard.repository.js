const { pool } = require('../../core/config/database');

async function getAdminOrDosenDashboardStats({ periodeId, fakultasIdFilter = null, pembinaUserIdFilter = null }) {
  // 1. Total Laporan Yaumi Peserta
  let yaumiSql = `
    SELECT COUNT(DISTINCT ly.id) AS cnt
    FROM log_amalan_yaumi ly
    JOIN sesi_yaumi s ON ly.sesi_id = s.id
    JOIN pendaftaran_periode pp ON ly.pendaftaran_id = pp.id
    JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
    JOIN program_studi ps ON mp.prodi_id = ps.id
    LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
    LEFT JOIN kelompok k ON ak.kelompok_id = k.id
    LEFT JOIN mentor m ON k.mentor_id = m.id
    LEFT JOIN users u_m ON m.user_id = u_m.id
    LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = ?
    LEFT JOIN dosen d ON dmp.dosen_id = d.id
    WHERE s.periode_id = ? AND ly.responden_role = 'peserta'
  `;
  const yaumiParams = [periodeId, periodeId];
  if (fakultasIdFilter) {
    yaumiSql += ' AND ps.fakultas_id = ?';
    yaumiParams.push(fakultasIdFilter);
  }
  if (pembinaUserIdFilter) {
    yaumiSql += ' AND (k.pembina_id = ? OR m.pembina_id = ? OR u_m.pembina_id = ? OR d.user_id = ?)';
    yaumiParams.push(pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter);
  }

  // 2. Jumlah Asisten Aktif Membina Kelompok
  let mentorSql = `
    SELECT COUNT(DISTINCT k.mentor_id) AS cnt
    FROM kelompok k
    JOIN mentor m ON k.mentor_id = m.id
    JOIN users u_m ON m.user_id = u_m.id
    JOIN program_studi ps ON m.prodi_id = ps.id
    LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
    LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = ?
    LEFT JOIN dosen d ON dmp.dosen_id = d.id
    WHERE k.periode_id = ?
  `;
  const mentorParams = [periodeId, periodeId];
  if (fakultasIdFilter) {
    mentorSql += ' AND COALESCE(ps_k.fakultas_id, ps.fakultas_id) = ?';
    mentorParams.push(fakultasIdFilter);
  }
  if (pembinaUserIdFilter) {
    mentorSql += ' AND (k.pembina_id = ? OR m.pembina_id = ? OR u_m.pembina_id = ? OR d.user_id = ?)';
    mentorParams.push(pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter);
  }

  // 3. Tingkat Kehadiran Pertemuan
  let absensiSql = `
    SELECT
      SUM(CASE WHEN a.status_kehadiran = 'hadir' THEN 1 ELSE 0 END) AS total_hadir,
      COUNT(a.id) AS total_slot
    FROM absensi a
    JOIN jadwal_pertemuan jp ON a.jadwal_id = jp.id
    JOIN kelompok k ON jp.kelompok_id = k.id
    JOIN mentor m ON k.mentor_id = m.id
    JOIN users u_m ON m.user_id = u_m.id
    JOIN program_studi ps ON m.prodi_id = ps.id
    LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
    LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = ?
    LEFT JOIN dosen d ON dmp.dosen_id = d.id
    WHERE k.periode_id = ?
  `;
  const absensiParams = [periodeId, periodeId];
  if (fakultasIdFilter) {
    absensiSql += ' AND COALESCE(ps_k.fakultas_id, ps.fakultas_id) = ?';
    absensiParams.push(fakultasIdFilter);
  }
  if (pembinaUserIdFilter) {
    absensiSql += ' AND (k.pembina_id = ? OR m.pembina_id = ? OR u_m.pembina_id = ? OR d.user_id = ?)';
    absensiParams.push(pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter);
  }

  // 4. Rata-rata Tilawah Peserta
  let tilawahSql = `
    SELECT COALESCE(ROUND(AVG(d_ay.nilai_capaian), 1), 0) AS rata_tilawah
    FROM detail_amalan_yaumi d_ay
    JOIN master_amalan_yaumi ma ON d_ay.amalan_id = ma.id
    JOIN log_amalan_yaumi ly ON d_ay.log_id = ly.id
    JOIN sesi_yaumi s ON ly.sesi_id = s.id
    JOIN pendaftaran_periode pp ON ly.pendaftaran_id = pp.id
    JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
    JOIN program_studi ps ON mp.prodi_id = ps.id
    LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
    LEFT JOIN kelompok k ON ak.kelompok_id = k.id
    LEFT JOIN mentor m ON k.mentor_id = m.id
    LEFT JOIN users u_m ON m.user_id = u_m.id
    LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = ?
    LEFT JOIN dosen d ON dmp.dosen_id = d.id
    WHERE s.periode_id = ? AND ly.responden_role = 'peserta' AND ma.nama_amalan LIKE 'Tilawah%'
  `;
  const tilawahParams = [periodeId, periodeId];
  if (fakultasIdFilter) {
    tilawahSql += ' AND ps.fakultas_id = ?';
    tilawahParams.push(fakultasIdFilter);
  }
  if (pembinaUserIdFilter) {
    tilawahSql += ' AND (k.pembina_id = ? OR m.pembina_id = ? OR u_m.pembina_id = ? OR d.user_id = ?)';
    tilawahParams.push(pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter);
  }

  // 5. Tren Laporan Pekanan P1-P18
  let weeklyJoinFilter = '';
  const weeklyParams = [periodeId];
  if (fakultasIdFilter || pembinaUserIdFilter) {
    weeklyJoinFilter = `
      AND ly.pendaftaran_id IN (
        SELECT pp_w.id
        FROM pendaftaran_periode pp_w
        JOIN mahasiswa_peserta mp_w ON pp_w.peserta_id = mp_w.id
        JOIN program_studi ps_w ON mp_w.prodi_id = ps_w.id
        LEFT JOIN anggota_kelompok ak_w ON ak_w.pendaftaran_id = pp_w.id AND ak_w.status_keanggotaan = 'aktif'
        LEFT JOIN kelompok k_w ON ak_w.kelompok_id = k_w.id
        LEFT JOIN mentor m_w ON k_w.mentor_id = m_w.id
        LEFT JOIN users u_mw ON m_w.user_id = u_mw.id
        LEFT JOIN dosen_mentor_pj dmp_w ON dmp_w.mentor_id = m_w.id AND dmp_w.periode_id = ?
        LEFT JOIN dosen d_w ON dmp_w.dosen_id = d_w.id
        WHERE pp_w.periode_id = ?
          ${fakultasIdFilter ? 'AND ps_w.fakultas_id = ?' : ''}
          ${pembinaUserIdFilter ? 'AND (k_w.pembina_id = ? OR m_w.pembina_id = ? OR u_mw.pembina_id = ? OR d_w.user_id = ?)' : ''}
      )
    `;
    weeklyParams.push(periodeId, periodeId);
    if (fakultasIdFilter) weeklyParams.push(fakultasIdFilter);
    if (pembinaUserIdFilter) {
      weeklyParams.push(pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter);
    }
  }

  const weeklySql = `
    SELECT s.pekan_ke, COUNT(ly.id) AS jumlah_laporan
    FROM sesi_yaumi s
    LEFT JOIN log_amalan_yaumi ly
      ON ly.sesi_id = s.id AND ly.responden_role = 'peserta' ${weeklyJoinFilter}
    WHERE s.periode_id = ?
    GROUP BY s.pekan_ke
    ORDER BY s.pekan_ke ASC
  `;
  weeklyParams.push(periodeId);

  const [[[yaumiRow]], [[mentorRow]], [[absensiRow]], [[tilawahRow]], [weeklyRows], [fakultasStats]] = await Promise.all([
    pool.query(yaumiSql, yaumiParams),
    pool.query(mentorSql, mentorParams),
    pool.query(absensiSql, absensiParams),
    pool.query(tilawahSql, tilawahParams),
    pool.query(weeklySql, weeklyParams),
    pool.query(
      `SELECT
         f.id,
         f.nama_fakultas,
         f.kode_fakultas,
         COUNT(ly.id) AS total_laporan
       FROM fakultas f
       LEFT JOIN program_studi ps ON ps.fakultas_id = f.id
       LEFT JOIN mahasiswa_peserta mp ON mp.prodi_id = ps.id
       LEFT JOIN pendaftaran_periode pp ON pp.peserta_id = mp.id AND pp.periode_id = ?
       LEFT JOIN log_amalan_yaumi ly ON ly.pendaftaran_id = pp.id AND ly.responden_role = 'peserta'
       ${fakultasIdFilter ? 'WHERE f.id = ?' : ''}
       GROUP BY f.id, f.nama_fakultas, f.kode_fakultas
       ORDER BY total_laporan DESC, f.nama_fakultas ASC`,
      fakultasIdFilter ? [periodeId, fakultasIdFilter] : [periodeId]
    )
  ]);

  const weeklyMap = new Map(weeklyRows.map((w) => [Number(w.pekan_ke), Number(w.jumlah_laporan)]));
  const weeklyTrend = Array.from({ length: 18 }, (_, i) => ({
    label: `P${i + 1}`,
    count: weeklyMap.get(i + 1) || 0
  }));

  const hadir = Number(absensiRow.total_hadir) || 0;
  const slot = Number(absensiRow.total_slot) || 0;
  const tingkatKehadiran = slot > 0 ? Number(((hadir / slot) * 100).toFixed(1)) : 0;

  return {
    totalLaporanMasuk: Number(yaumiRow.cnt) || 0,
    jumlahMentor: Number(mentorRow.cnt) || 0,
    tingkatKehadiran,
    hadirCount: hadir,
    slotCount: slot,
    rataTilawah: Number(tilawahRow.rata_tilawah) || 0,
    weeklyTrend,
    fakultasStats
  };
}

async function getMentorDashboardStats({ periodeId, mentorId }) {
  const [[stats]] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM kelompok WHERE periode_id = ? AND mentor_id = ?) AS total_kelompok,
       (SELECT COUNT(*) FROM anggota_kelompok ak JOIN kelompok k ON ak.kelompok_id = k.id
        WHERE k.periode_id = ? AND k.mentor_id = ? AND ak.status_keanggotaan = 'aktif') AS total_peserta,
       (SELECT COUNT(*) FROM log_amalan_yaumi ly
        JOIN sesi_yaumi s ON ly.sesi_id = s.id
        JOIN pendaftaran_periode pp ON ly.pendaftaran_id = pp.id
        JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
        JOIN kelompok k ON ak.kelompok_id = k.id
        WHERE s.periode_id = ? AND k.mentor_id = ? AND ly.responden_role = 'peserta') AS laporan_yaumi_binaan,
       COALESCE((
         SELECT ROUND(AVG(a.nilai_praktik), 1)
         FROM absensi a
         JOIN jadwal_pertemuan jp ON a.jadwal_id = jp.id
         JOIN kelompok k ON jp.kelompok_id = k.id
         WHERE k.periode_id = ? AND k.mentor_id = ? AND a.nilai_praktik IS NOT NULL
       ), 0) AS rata_nilai_praktik_binaan`,
    [periodeId, mentorId, periodeId, mentorId, periodeId, mentorId, periodeId, mentorId]
  );

  const [weeklyRows] = await pool.query(
    `SELECT
       s.pekan_ke,
       COUNT(ly.id) AS jumlah_laporan
     FROM sesi_yaumi s
     LEFT JOIN log_amalan_yaumi ly ON ly.sesi_id = s.id AND ly.responden_role = 'peserta'
       AND ly.pendaftaran_id IN (
         SELECT ak.pendaftaran_id FROM anggota_kelompok ak
         JOIN kelompok k ON ak.kelompok_id = k.id
         WHERE k.periode_id = ? AND k.mentor_id = ? AND ak.status_keanggotaan = 'aktif'
       )
     WHERE s.periode_id = ?
     GROUP BY s.pekan_ke
     ORDER BY s.pekan_ke ASC`,
    [periodeId, mentorId, periodeId]
  );

  const weeklyMap = new Map(weeklyRows.map((w) => [Number(w.pekan_ke), Number(w.jumlah_laporan)]));
  const weeklyTrend = Array.from({ length: 18 }, (_, i) => ({
    label: `P${i + 1}`,
    count: weeklyMap.get(i + 1) || 0
  }));

  return {
    totalKelompok: Number(stats.total_kelompok) || 0,
    totalPeserta: Number(stats.total_peserta) || 0,
    laporanYaumiBinaan: Number(stats.laporan_yaumi_binaan) || 0,
    rataNilaiPraktikBinaan: Number(stats.rata_nilai_praktik_binaan) || 0,
    weeklyTrend
  };
}

async function getPesertaDashboardStats({ periodeId, userId }) {
  const [[info]] = await pool.query(
    `SELECT
       pp.id AS pendaftaran_id,
       pp.status_verifikasi,
       pp.status_kelulusan,
       pp.nilai_mentor,
       mp.nim,
       mp.nama_lengkap,
       ps.fakultas_id,
       k.nama_kelompok,
       m.nama_lengkap AS mentor_nama,
       m.no_hp AS mentor_hp
     FROM mahasiswa_peserta mp
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN pendaftaran_periode pp ON pp.peserta_id = mp.id
     LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
     LEFT JOIN kelompok k ON ak.kelompok_id = k.id
     LEFT JOIN mentor m ON k.mentor_id = m.id
     WHERE mp.user_id = ? AND pp.periode_id = ? LIMIT 1`,
    [userId, periodeId]
  );

  if (!info) return null;

  const [riwayatYaumi] = await pool.query(
    `SELECT
       s.pekan_ke,
       s.judul_pekan,
       ly.id AS log_id,
       (SELECT COUNT(*) FROM detail_amalan_yaumi d WHERE d.log_id = ly.id AND d.nilai_capaian > 0) AS item_terisi,
       (SELECT COUNT(*) FROM detail_amalan_yaumi d WHERE d.log_id = ly.id) AS total_item
     FROM sesi_yaumi s
     LEFT JOIN log_amalan_yaumi ly ON ly.sesi_id = s.id AND ly.pendaftaran_id = ? AND ly.responden_role = 'peserta'
     WHERE s.periode_id = ? AND s.status_publikasi != 'draft'
     ORDER BY s.pekan_ke ASC`,
    [info.pendaftaran_id, periodeId]
  );

  const terisi = riwayatYaumi.filter((r) => r.log_id !== null);

  return {
    info,
    riwayatYaumi,
    totalYaumiTerisi: terisi.length,
    totalSesiYaumiTersedia: riwayatYaumi.length
  };
}

// =========================================================================
// EVENT, REMINDER EVENT & SPONSORSHIP
// =========================================================================
async function getDashboardEvents({ fakultasId = null, isManager = false }) {
  const conditions = [];
  const params = [];

  if (!isManager) {
    conditions.push("e.status_publikasi = 'published'");
    conditions.push('e.tanggal_mulai >= DATE_SUB(NOW(), INTERVAL 1 DAY)');
    if (fakultasId) {
      conditions.push('(e.fakultas_id IS NULL OR e.fakultas_id = ?)');
      params.push(fakultasId);
    }
  } else if (fakultasId) {
    conditions.push('(e.fakultas_id IS NULL OR e.fakultas_id = ?)');
    params.push(fakultasId);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT
       e.*,
       f.kode_fakultas,
       f.nama_fakultas,
       TIMESTAMPDIFF(HOUR, NOW(), e.tanggal_mulai) AS jam_menuju_event
     FROM aai_events e
     LEFT JOIN fakultas f ON e.fakultas_id = f.id
     ${whereSql}
     ORDER BY e.tanggal_mulai ASC
     LIMIT 12`,
    params
  );

  return rows;
}

async function getEventById(eventId) {
  const [[row]] = await pool.query(
    `SELECT e.*, f.kode_fakultas, f.nama_fakultas
     FROM aai_events e
     LEFT JOIN fakultas f ON e.fakultas_id = f.id
     WHERE e.id = ? LIMIT 1`,
    [eventId]
  );
  return row || null;
}

async function createEvent(data) {
  const [res] = await pool.query(
    `INSERT INTO aai_events
     (periode_id, fakultas_id, judul, deskripsi, gambar_url, kategori, lokasi, tanggal_mulai, tanggal_selesai, tautan_pendaftaran, target_role, status_publikasi, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?)`,
    [
      data.periodeId || null,
      data.fakultasId || null,
      data.judul,
      data.deskripsi || null,
      data.gambarUrl || null,
      data.kategori || 'kajian_akbar',
      data.lokasi || null,
      data.tanggalMulai,
      data.tanggalSelesai || null,
      data.tautanPendaftaran || null,
      data.targetRole || 'semua',
      data.createdBy || null
    ]
  );
  return res.insertId;
}

async function deleteEventById(eventId) {
  const [res] = await pool.query('DELETE FROM aai_events WHERE id = ?', [eventId]);
  return res.affectedRows > 0;
}

async function markEventReminderSent(eventId) {
  await pool.query('UPDATE aai_events SET reminder_sent_at = NOW() WHERE id = ?', [eventId]);
}

async function getEventRecipients(eventRow, periodeId) {
  const recipients = [];
  const target = eventRow.target_role || 'semua';
  const fakId = eventRow.fakultas_id || null;

  if (target === 'semua' || target === 'peserta') {
    const [pesertaRows] = await pool.query(
      `SELECT DISTINCT u.id AS userId, u.email, mp.no_hp
       FROM users u
       JOIN mahasiswa_peserta mp ON mp.user_id = u.id
       JOIN program_studi ps ON mp.prodi_id = ps.id
       JOIN pendaftaran_periode pp ON pp.peserta_id = mp.id
       WHERE u.is_active = 1
         ${periodeId ? 'AND pp.periode_id = ?' : ''}
         ${fakId ? 'AND ps.fakultas_id = ?' : ''}`,
      [...(periodeId ? [periodeId] : []), ...(fakId ? [fakId] : [])]
    );
    recipients.push(...pesertaRows);
  }

  if (target === 'semua' || target === 'mentor') {
    const [mentorRows] = await pool.query(
      `SELECT DISTINCT u.id AS userId, u.email, m.no_hp
       FROM users u
       JOIN mentor m ON m.user_id = u.id
       JOIN program_studi ps ON m.prodi_id = ps.id
       WHERE u.is_active = 1 AND m.status_aktif = 1
         ${fakId ? 'AND ps.fakultas_id = ?' : ''}`,
      fakId ? [fakId] : []
    );
    recipients.push(...mentorRows);
  }

  if (target === 'semua' || target === 'pembina') {
    const [pembinaRows] = await pool.query(
      `SELECT DISTINCT u.id AS userId, u.email, d.no_hp
       FROM users u
       JOIN roles r ON u.role_id = r.id
       LEFT JOIN dosen d ON d.user_id = u.id
       WHERE u.is_active = 1 AND r.kode_role IN ('pembina', 'dosen')
         ${fakId ? 'AND (COALESCE(d.fakultas_id, u.fakultas_id) IS NULL OR COALESCE(d.fakultas_id, u.fakultas_id) = ?)' : ''}`,
      fakId ? [fakId] : []
    );
    recipients.push(...pembinaRows);
  }

  return recipients;
}

async function getAllSponsors(includeInactive = false) {
  const whereSql = includeInactive ? '' : 'WHERE is_active = 1';
  const [rows] = await pool.query(
    `SELECT * FROM aai_sponsors
     ${whereSql}
     ORDER BY FIELD(tingkat, 'utama', 'pendukung', 'media_partner'), urutan ASC, id ASC`
  );
  return rows;
}

async function createSponsor(data) {
  const [res] = await pool.query(
    `INSERT INTO aai_sponsors (nama_sponsor, tingkat, logo_url, website_url, deskripsi_singkat, urutan, is_active)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [
      data.namaSponsor,
      data.tingkat || 'pendukung',
      data.logoUrl || null,
      data.websiteUrl || null,
      data.deskripsiSingkat || null,
      Number(data.urutan) || 1
    ]
  );
  return res.insertId;
}

async function toggleSponsorStatus(sponsorId) {
  const [res] = await pool.query(
    'UPDATE aai_sponsors SET is_active = IF(is_active = 1, 0, 1) WHERE id = ?',
    [sponsorId]
  );
  return res.affectedRows > 0;
}

async function deleteSponsorById(sponsorId) {
  const [res] = await pool.query('DELETE FROM aai_sponsors WHERE id = ?', [sponsorId]);
  return res.affectedRows > 0;
}

async function getAllFakultasSimple() {
  const [rows] = await pool.query('SELECT id, kode_fakultas, nama_fakultas FROM fakultas ORDER BY kode_fakultas ASC');
  return rows;
}

module.exports = {
  getAdminOrDosenDashboardStats,
  getMentorDashboardStats,
  getPesertaDashboardStats,
  getDashboardEvents,
  getEventById,
  createEvent,
  deleteEventById,
  markEventReminderSent,
  getEventRecipients,
  getAllSponsors,
  createSponsor,
  toggleSponsorStatus,
  deleteSponsorById,
  getAllFakultasSimple
};