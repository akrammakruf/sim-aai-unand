const { pool, withTransaction } = require('../../core/config/database');

async function insertLog({
  userId = null,
  username,
  role,
  aksi,
  modul,
  recordId = null,
  dataLama = null,
  dataBaru = null,
  ipAddress = null,
  userAgent = null
}) {
  await pool.query(
    `INSERT INTO activity_logs
      (user_id, username_snapshot, role_snapshot, aksi, modul, record_id, data_lama, data_baru, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      username || 'system',
      role || 'system',
      aksi,
      modul,
      recordId !== null ? String(recordId) : null,
      dataLama ? JSON.stringify(dataLama) : null,
      dataBaru ? JSON.stringify(dataBaru) : null,
      ipAddress,
      userAgent
    ]
  );
}

async function findPaginatedLogs({ modul, aksi, search, limit, offset }) {
  const conditions = [];
  const params = [];

  if (modul) {
    conditions.push('modul = ?');
    params.push(modul);
  }
  if (aksi) {
    conditions.push('aksi = ?');
    params.push(aksi);
  }
  if (search) {
    conditions.push('(username_snapshot LIKE ? OR record_id LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM activity_logs ${whereClause}`,
    params
  );

  const [rows] = await pool.query(
    `SELECT
       id, user_id, username_snapshot, role_snapshot,
       aksi, modul, record_id, data_lama, data_baru,
       ip_address, created_at
     FROM activity_logs
     ${whereClause}
     ORDER BY id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { rows, total };
}

/**
 * Cold Archiving atomik (ACID) untuk memindahkan data rinci periode lama ke tabel archive_*
 */
async function executeColdArchivePeriode(periodeId) {
  return withTransaction(async (conn) => {
    // 1. Pindahkan catatan rinci absensi pada periode terkait ke archive_absensi
    const [insertAbsensiRes] = await conn.query(
      `INSERT IGNORE INTO archive_absensi
        (id, periode_id, jadwal_id, pendaftaran_id, status_kehadiran, catatan, waktu_catat)
       SELECT
        a.id, k.periode_id, a.jadwal_id, a.pendaftaran_id, a.status_kehadiran, a.catatan, a.waktu_catat
       FROM absensi a
       JOIN jadwal_pertemuan jp ON a.jadwal_id = jp.id
       JOIN kelompok k ON jp.kelompok_id = k.id
       WHERE k.periode_id = ?`,
      [periodeId]
    );

    const [deleteAbsensiRes] = await conn.query(
      `DELETE a FROM absensi a
       JOIN jadwal_pertemuan jp ON a.jadwal_id = jp.id
       JOIN kelompok k ON jp.kelompok_id = k.id
       WHERE k.periode_id = ?`,
      [periodeId]
    );

    // 2. Pindahkan log aktivitas yang berusia > 2 tahun ke archive_activity_logs
    const [insertLogsRes] = await conn.query(
      `INSERT IGNORE INTO archive_activity_logs
        (id, user_id, username_snapshot, role_snapshot, aksi, modul, record_id, data_lama, data_baru, ip_address, created_at)
       SELECT
        id, user_id, username_snapshot, role_snapshot, aksi, modul, record_id, data_lama, data_baru, ip_address, created_at
       FROM activity_logs
       WHERE created_at < DATE_SUB(NOW(), INTERVAL 2 YEAR)`
    );

    const [deleteLogsRes] = await conn.query(
      `DELETE FROM activity_logs
       WHERE created_at < DATE_SUB(NOW(), INTERVAL 2 YEAR)`
    );

    // 3. Bersihkan notifikasi yang sudah dibaca > 90 hari
    const [deleteNotifRes] = await conn.query(
      `DELETE FROM notifications
       WHERE is_read = 1 AND created_at < DATE_SUB(NOW(), INTERVAL 90 DAY)`
    );

    // 4. Ubah status periode menjadi 'arsip'
    await conn.query(
      "UPDATE periode_akademik SET status = 'arsip' WHERE id = ?",
      [periodeId]
    );

    return {
      archivedAbsensiCount: insertAbsensiRes.affectedRows || deleteAbsensiRes.affectedRows || 0,
      archivedLogsCount: insertLogsRes.affectedRows || deleteLogsRes.affectedRows || 0,
      prunedNotificationsCount: deleteNotifRes.affectedRows || 0
    };
  });
}

module.exports = {
  insertLog,
  findPaginatedLogs,
  executeColdArchivePeriode
};