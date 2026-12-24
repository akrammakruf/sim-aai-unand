const { pool, withTransaction } = require('../../core/config/database');

async function getGroupedMasterAmalan() {
  const [rows] = await pool.query(
    `SELECT
       id,
       kelompok_amalan,
       nama_amalan,
       satuan,
       target_pekanan,
       urutan,
       is_active
     FROM master_amalan_yaumi
     WHERE is_active = 1
     ORDER BY urutan ASC, id ASC`
  );
  return rows;
}

async function getAllSesiByPeriode(periodeId, onlyPublished = false) {
  const filter = onlyPublished ? "AND s.status_publikasi != 'draft'" : '';
  const [rows] = await pool.query(
    `SELECT
       s.id,
       s.periode_id,
       s.pekan_ke,
       s.judul_pekan,
       DATE_FORMAT(s.tanggal_mulai, '%Y-%m-%d') AS tanggal_mulai,
       DATE_FORMAT(s.tanggal_selesai, '%Y-%m-%d') AS tanggal_selesai,
       s.target_responden,
       s.catatan_admin,
       s.status_publikasi,
       s.published_at,
       (SELECT COUNT(*) FROM sesi_yaumi_indikator syi WHERE syi.sesi_id = s.id) AS jumlah_indikator,
       (SELECT COUNT(*) FROM log_amalan_yaumi ly WHERE ly.sesi_id = s.id AND ly.responden_role = 'peserta') AS total_respon_peserta,
       (SELECT COUNT(*) FROM log_amalan_yaumi ly WHERE ly.sesi_id = s.id AND ly.responden_role = 'mentor') AS total_respon_mentor
     FROM sesi_yaumi s
     WHERE s.periode_id = ? ${filter}
     ORDER BY s.pekan_ke ASC`,
    [periodeId]
  );
  return rows;
}

async function getSesiIndikatorList(sesiId) {
  const [rows] = await pool.query(
    `SELECT
       m.id,
       m.kelompok_amalan,
       m.nama_amalan,
       m.satuan,
       m.target_pekanan,
       m.urutan
     FROM sesi_yaumi_indikator syi
     JOIN master_amalan_yaumi m ON syi.amalan_id = m.id
     WHERE syi.sesi_id = ?
     ORDER BY m.urutan ASC, m.id ASC`,
    [sesiId]
  );
  return rows;
}

async function createDraftSesiYaumi({
  periodeId,
  pekanKe,
  judulPekan,
  tanggalMulai,
  tanggalSelesai,
  targetResponden,
  catatanAdmin,
  amalanIds,
  createdBy
}) {
  return withTransaction(async (conn) => {
    const [res] = await conn.query(
      `INSERT INTO sesi_yaumi
        (periode_id, pekan_ke, judul_pekan, tanggal_mulai, tanggal_selesai, target_responden, catatan_admin, status_publikasi, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
      [periodeId, pekanKe, judulPekan, tanggalMulai, tanggalSelesai, targetResponden, catatanAdmin || null, createdBy]
    );

    const sesiId = res.insertId;
    if (amalanIds.length > 0) {
      const placeholders = amalanIds.map(() => '(?, ?)').join(', ');
      const values = amalanIds.flatMap((aid) => [sesiId, aid]);
      await conn.query(
        `INSERT INTO sesi_yaumi_indikator (sesi_id, amalan_id) VALUES ${placeholders}`,
        values
      );
    }
    return sesiId;
  });
}

async function publishSesiYaumi(sesiId, periodeId) {
  const [[sesi]] = await pool.query(
    'SELECT * FROM sesi_yaumi WHERE id = ? AND periode_id = ? LIMIT 1',
    [sesiId, periodeId]
  );
  if (!sesi) return null;

  await pool.query(
    `UPDATE sesi_yaumi
     SET status_publikasi = 'published', published_at = NOW()
     WHERE id = ?`,
    [sesiId]
  );

  return sesi;
}

async function getSesiNotificationRecipients(targetResponden, periodeId) {
  const recipients = [];

  if (targetResponden === 'semua' || targetResponden === 'mentor') {
    const [mentorRows] = await pool.query(
      `SELECT DISTINCT u.id AS userId, u.email, m.no_hp
       FROM mentor m
       JOIN users u ON m.user_id = u.id
       WHERE u.is_active = 1 AND m.status_aktif = 1`
    );
    recipients.push(...mentorRows);
  }

  if (targetResponden === 'semua' || targetResponden === 'peserta') {
    const [pesertaRows] = await pool.query(
      `SELECT DISTINCT u.id AS userId, u.email, mp.no_hp
       FROM pendaftaran_periode pp
       JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
       JOIN users u ON mp.user_id = u.id
       WHERE pp.periode_id = ? AND pp.status_verifikasi = 'terverifikasi' AND u.is_active = 1`,
      [periodeId]
    );
    recipients.push(...pesertaRows);
  }

  return recipients;
}

async function closeSesiYaumi(sesiId, periodeId) {
  const [res] = await pool.query(
    "UPDATE sesi_yaumi SET status_publikasi = 'closed' WHERE id = ? AND periode_id = ?",
    [sesiId, periodeId]
  );
  return res.affectedRows > 0;
}

async function findActivePendaftaranPeserta(userId, periodeId) {
  const [[row]] = await pool.query(
    `SELECT
       pp.id AS pendaftaran_id,
       pp.status_verifikasi,
       mp.nim,
       mp.nama_lengkap,
       k.nama_kelompok,
       m.nama_lengkap AS mentor_nama
     FROM mahasiswa_peserta mp
     JOIN pendaftaran_periode pp ON pp.peserta_id = mp.id
     LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
     LEFT JOIN kelompok k ON ak.kelompok_id = k.id
     LEFT JOIN mentor m ON k.mentor_id = m.id
     WHERE mp.user_id = ? AND pp.periode_id = ? LIMIT 1`,
    [userId, periodeId]
  );
  return row || null;
}

async function findMentorByUserId(userId) {
  const [[row]] = await pool.query('SELECT id, nim, nama_lengkap FROM mentor WHERE user_id = ? LIMIT 1', [userId]);
  return row || null;
}

async function getExistingSubmission({ sesiId, respondenRole, pendaftaranId, mentorId }) {
  const condition = respondenRole === 'mentor'
    ? 'sesi_id = ? AND responden_role = ? AND mentor_id = ?'
    : 'sesi_id = ? AND responden_role = ? AND pendaftaran_id = ?';
  const targetId = respondenRole === 'mentor' ? mentorId : pendaftaranId;

  const [[header]] = await pool.query(
    `SELECT * FROM log_amalan_yaumi WHERE ${condition} LIMIT 1`,
    [sesiId, respondenRole, targetId]
  );

  if (!header) return { header: null, detailMap: {} };

  const [details] = await pool.query(
    'SELECT amalan_id, nilai_capaian FROM detail_amalan_yaumi WHERE log_id = ?',
    [header.id]
  );

  const detailMap = {};
  for (const d of details) {
    detailMap[d.amalan_id] = d;
  }

  return { header, detailMap };
}

async function upsertWeeklySubmission({
  sesiId,
  respondenRole,
  pendaftaranId,
  mentorId,
  topikBahasan,
  kesanSaran,
  items
}) {
  return withTransaction(async (conn) => {
    const condition = respondenRole === 'mentor'
      ? 'sesi_id = ? AND responden_role = ? AND mentor_id = ?'
      : 'sesi_id = ? AND responden_role = ? AND pendaftaran_id = ?';
    const targetId = respondenRole === 'mentor' ? mentorId : pendaftaranId;

    const [[existing]] = await conn.query(
      `SELECT id FROM log_amalan_yaumi WHERE ${condition} LIMIT 1`,
      [sesiId, respondenRole, targetId]
    );

    let logId;
    if (existing) {
      logId = existing.id;
      await conn.query(
        `UPDATE log_amalan_yaumi
         SET topik_bahasan = ?, kesan_saran = ?, total_skor = 0
         WHERE id = ?`,
        [topikBahasan || null, kesanSaran || null, logId]
      );
    } else {
      const [ins] = await conn.query(
        `INSERT INTO log_amalan_yaumi
          (sesi_id, responden_role, pendaftaran_id, mentor_id, topik_bahasan, kesan_saran, total_skor)
         VALUES (?, ?, ?, ?, ?, ?, 0)`,
        [
          sesiId,
          respondenRole,
          respondenRole === 'peserta' ? pendaftaranId : null,
          respondenRole === 'mentor' ? mentorId : null,
          topikBahasan || null,
          kesanSaran || null
        ]
      );
      logId = ins.insertId;
    }

    for (const item of items) {
      await conn.query(
        `INSERT INTO detail_amalan_yaumi (log_id, amalan_id, nilai_capaian, persentase_item)
         VALUES (?, ?, ?, 0)
         ON DUPLICATE KEY UPDATE
           nilai_capaian = VALUES(nilai_capaian)`,
        [logId, item.amalanId, item.nilaiCapaian]
      );
    }

    return logId;
  });
}

async function attachDetailsToLogs(logs) {
  if (!logs || logs.length === 0) return [];
  const logIds = logs.map((l) => l.log_id);
  const placeholders = logIds.map(() => '?').join(', ');

  const [detailRows] = await pool.query(
    `SELECT
       d.log_id,
       d.amalan_id,
       d.nilai_capaian,
       ma.kelompok_amalan,
       ma.nama_amalan,
       ma.satuan,
       ma.target_pekanan,
       ma.urutan
     FROM detail_amalan_yaumi d
     JOIN master_amalan_yaumi ma ON d.amalan_id = ma.id
     WHERE d.log_id IN (${placeholders})
     ORDER BY ma.urutan ASC, ma.id ASC`,
    logIds
  );

  const groupedByLog = {};
  for (const row of detailRows) {
    if (!groupedByLog[row.log_id]) {
      groupedByLog[row.log_id] = {
        byCategory: {},
        flatMap: {},
        totalFilled: 0,
        totalItems: 0
      };
    }
    const bucket = groupedByLog[row.log_id];
    if (!bucket.byCategory[row.kelompok_amalan]) {
      bucket.byCategory[row.kelompok_amalan] = [];
    }
    bucket.byCategory[row.kelompok_amalan].push(row);
    bucket.flatMap[row.nama_amalan] = row.nilai_capaian;
    bucket.totalItems += 1;
    if (Number(row.nilai_capaian) > 0) {
      bucket.totalFilled += 1;
    }
  }

  return logs.map((l) => {
    const info = groupedByLog[l.log_id] || { byCategory: {}, flatMap: {}, totalFilled: 0, totalItems: 0 };
    return {
      ...l,
      detailsByCategory: info.byCategory,
      detailFlatMap: info.flatMap,
      totalFilled: info.totalFilled,
      totalItems: info.totalItems
    };
  });
}

async function getPesertaLogsMonitoring({
  periodeId,
  mentorIdFilter = null,
  dosenIdFilter = null,
  fakultasIdFilter = null,
  sesiIdFilter = '',
  kelompokIdFilter = '',
  search = ''
}) {
  const conditions = ['s.periode_id = ?', "ly.responden_role = 'peserta'"];
  const params = [periodeId];

  if (fakultasIdFilter) {
    conditions.push('ps.fakultas_id = ?');
    params.push(fakultasIdFilter);
  }
  if (mentorIdFilter) {
    conditions.push('k.mentor_id = ?');
    params.push(mentorIdFilter);
  }
  if (dosenIdFilter) {
    conditions.push('dmp.dosen_id = ?');
    params.push(dosenIdFilter);
  }
  if (sesiIdFilter) {
    conditions.push('s.id = ?');
    params.push(sesiIdFilter);
  }
  if (kelompokIdFilter) {
    conditions.push('k.id = ?');
    params.push(kelompokIdFilter);
  }
  if (search) {
    conditions.push('(mp.nim LIKE ? OR mp.nama_lengkap LIKE ? OR k.nama_kelompok LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const [rows] = await pool.query(
    `SELECT
       ly.id AS log_id,
       ly.topik_bahasan,
       ly.kesan_saran,
       ly.submitted_at,
       s.pekan_ke,
       s.judul_pekan,
       mp.nim,
       mp.nama_lengkap,
       f.kode_fakultas,
       k.nama_kelompok,
       m.nama_lengkap AS mentor_nama,
       COALESCE((
         SELECT d.nilai_capaian FROM detail_amalan_yaumi d
         JOIN master_amalan_yaumi ma ON d.amalan_id = ma.id
         WHERE d.log_id = ly.id AND ma.nama_amalan LIKE 'Tilawah%' LIMIT 1
       ), 0) AS tilawah_halaman,
       COALESCE((
         SELECT d.nilai_capaian FROM detail_amalan_yaumi d
         JOIN master_amalan_yaumi ma ON d.amalan_id = ma.id
         WHERE d.log_id = ly.id AND ma.nama_amalan = 'Sholat Fardhu' LIMIT 1
       ), 0) AS sholat_fardhu
     FROM log_amalan_yaumi ly
     JOIN sesi_yaumi s ON ly.sesi_id = s.id
     JOIN pendaftaran_periode pp ON ly.pendaftaran_id = pp.id
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
     LEFT JOIN kelompok k ON ak.kelompok_id = k.id
     LEFT JOIN mentor m ON k.mentor_id = m.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = pp.periode_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY s.pekan_ke DESC, ly.submitted_at DESC`,
    params
  );

  return attachDetailsToLogs(rows);
}

async function getMentorLogsMonitoringForAdmin({ periodeId, fakultasIdFilter = null, sesiIdFilter = '', search = '' }) {
  const conditions = ['s.periode_id = ?', "ly.responden_role = 'mentor'"];
  const params = [periodeId];

  if (fakultasIdFilter) {
    conditions.push('ps.fakultas_id = ?');
    params.push(fakultasIdFilter);
  }
  if (sesiIdFilter) {
    conditions.push('s.id = ?');
    params.push(sesiIdFilter);
  }
  if (search) {
    conditions.push('(m.nim LIKE ? OR m.nama_lengkap LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }

  const [rows] = await pool.query(
    `SELECT
       ly.id AS log_id,
       ly.topik_bahasan,
       ly.kesan_saran,
       ly.submitted_at,
       s.pekan_ke,
       s.judul_pekan,
       m.nim,
       m.nama_lengkap,
       m.jenis_kelamin,
       f.kode_fakultas,
       COALESCE((
         SELECT d.nilai_capaian FROM detail_amalan_yaumi d
         JOIN master_amalan_yaumi ma ON d.amalan_id = ma.id
         WHERE d.log_id = ly.id AND ma.nama_amalan LIKE 'Tilawah%' LIMIT 1
       ), 0) AS tilawah_halaman,
       COALESCE((
         SELECT d.nilai_capaian FROM detail_amalan_yaumi d
         JOIN master_amalan_yaumi ma ON d.amalan_id = ma.id
         WHERE d.log_id = ly.id AND ma.nama_amalan = 'Sholat Fardhu' LIMIT 1
       ), 0) AS sholat_fardhu
     FROM log_amalan_yaumi ly
     JOIN sesi_yaumi s ON ly.sesi_id = s.id
     JOIN mentor m ON ly.mentor_id = m.id
     LEFT JOIN program_studi ps ON m.prodi_id = ps.id
     LEFT JOIN fakultas f ON ps.fakultas_id = f.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY s.pekan_ke DESC, ly.submitted_at DESC`,
    params
  );

  return attachDetailsToLogs(rows);
}

async function getKelompokFilterOptions(periodeId, mentorIdFilter = null, fakultasIdFilter = null) {
  const cond = ['k.periode_id = ?'];
  const params = [periodeId];

  if (mentorIdFilter) {
    cond.push('k.mentor_id = ?');
    params.push(mentorIdFilter);
  }
  if (fakultasIdFilter) {
    cond.push('ps.fakultas_id = ?');
    params.push(fakultasIdFilter);
  }

  const [rows] = await pool.query(
    `SELECT k.id, k.nama_kelompok
     FROM kelompok k
     LEFT JOIN mentor m ON k.mentor_id = m.id
     LEFT JOIN program_studi ps ON m.prodi_id = ps.id
     WHERE ${cond.join(' AND ')}
     ORDER BY k.nama_kelompok ASC`,
    params
  );
  return rows;
}

module.exports = {
  getGroupedMasterAmalan,
  getAllSesiByPeriode,
  getSesiIndikatorList,
  createDraftSesiYaumi,
  publishSesiYaumi,
  getSesiNotificationRecipients,
  closeSesiYaumi,
  findActivePendaftaranPeserta,
  findMentorByUserId,
  getExistingSubmission,
  upsertWeeklySubmission,
  getPesertaLogsMonitoring,
  getMentorLogsMonitoringForAdmin,
  getKelompokFilterOptions
};