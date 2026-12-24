const bcrypt = require('bcryptjs');
const { pool, withTransaction } = require('../../core/config/database');

async function getAllDosenWithMappings(periodeId, fakultasIdFilter = null) {
  const params = [];
  let whereSql = '';
  if (fakultasIdFilter) {
    whereSql = 'WHERE d.fakultas_id = ?';
    params.push(fakultasIdFilter);
  }

  const [dosenRows] = await pool.query(
    `SELECT
       d.id,
       d.user_id,
       d.nip,
       d.nama_lengkap,
       d.no_hp,
       d.fakultas_id,
       d.is_active,
       u.username,
       u.email,
       f.kode_fakultas,
       f.nama_fakultas
     FROM dosen d
     JOIN users u ON d.user_id = u.id
     LEFT JOIN fakultas f ON d.fakultas_id = f.id
     ${whereSql}
     ORDER BY d.nama_lengkap ASC`,
    params
  );

  const [mappings] = await pool.query(
    `SELECT
       dmp.id,
       dmp.dosen_id,
       dmp.mentor_id,
       m.nim AS mentor_nim,
       m.nama_lengkap AS mentor_nama,
       m.jenis_kelamin AS mentor_gender,
       m.no_hp AS mentor_hp,
       (SELECT COUNT(*) FROM kelompok k WHERE k.mentor_id = m.id AND k.periode_id = ?) AS total_kelompok,
       (SELECT COUNT(*) FROM anggota_kelompok ak JOIN kelompok k ON ak.kelompok_id = k.id
        WHERE k.mentor_id = m.id AND k.periode_id = ? AND ak.status_keanggotaan = 'aktif') AS total_peserta
     FROM dosen_mentor_pj dmp
     JOIN mentor m ON dmp.mentor_id = m.id
     WHERE dmp.periode_id = ?
     ORDER BY m.nama_lengkap ASC`,
    [periodeId, periodeId, periodeId]
  );

  const mapByDosen = {};
  for (const m of mappings) {
    if (!mapByDosen[m.dosen_id]) mapByDosen[m.dosen_id] = [];
    mapByDosen[m.dosen_id].push(m);
  }

  return dosenRows.map((d) => ({
    ...d,
    mentorList: mapByDosen[d.id] || []
  }));
}

async function getAvailableMentorsForAssignment(periodeId, fakultasIdFilter = null) {
  const params = [periodeId];
  let fakWhere = '';
  if (fakultasIdFilter) {
    fakWhere = 'AND ps.fakultas_id = ?';
    params.push(fakultasIdFilter);
  }

  const [rows] = await pool.query(
    `SELECT
       m.id,
       m.nim,
       m.nama_lengkap,
       m.jenis_kelamin,
       f.kode_fakultas,
       dmp.dosen_id AS assigned_dosen_id,
       d.nama_lengkap AS assigned_dosen_nama
     FROM mentor m
     JOIN users u ON m.user_id = u.id
     LEFT JOIN program_studi ps ON m.prodi_id = ps.id
     LEFT JOIN fakultas f ON ps.fakultas_id = f.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = ?
     LEFT JOIN dosen d ON dmp.dosen_id = d.id
     WHERE u.is_active = 1 ${fakWhere}
     ORDER BY m.nama_lengkap ASC`,
    params
  );
  return rows;
}

async function getFakultasOptions(fakultasIdFilter = null) {
  if (fakultasIdFilter) {
    const [rows] = await pool.query(
      'SELECT id, kode_fakultas, nama_fakultas FROM fakultas WHERE id = ? ORDER BY kode_fakultas ASC',
      [fakultasIdFilter]
    );
    return rows;
  }
  const [rows] = await pool.query('SELECT id, kode_fakultas, nama_fakultas FROM fakultas ORDER BY kode_fakultas ASC');
  return rows;
}

async function createDosenAccount({ nip, namaLengkap, email, noHp, fakultasId, passwordPlain }) {
  return withTransaction(async (conn) => {
    const [[roleRow]] = await conn.query(
      "SELECT id FROM roles WHERE kode_role IN ('pembina', 'dosen') ORDER BY FIELD(kode_role, 'pembina', 'dosen') LIMIT 1"
    );
    if (!roleRow) {
      throw new Error('Role pembina/dosen belum terdaftar di database.');
    }

    const passwordHash = await bcrypt.hash(passwordPlain || nip, 10);
    const [userRes] = await conn.query(
      `INSERT INTO users (role_id, fakultas_id, username, email, password_hash, is_active, must_change_password)
       VALUES (?, ?, ?, ?, ?, 1, 0)`,
      [roleRow.id, fakultasId || null, nip, email, passwordHash]
    );

    const [dosenRes] = await conn.query(
      `INSERT INTO dosen (user_id, nip, nama_lengkap, fakultas_id, no_hp, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [userRes.insertId, nip, namaLengkap, fakultasId || null, noHp || null]
    );

    return dosenRes.insertId;
  });
}

async function verifyDosenAndMentorScope({ dosenId, mentorId, fakultasId }) {
  const [[dosenRow]] = await pool.query('SELECT id, fakultas_id FROM dosen WHERE id = ? LIMIT 1', [dosenId]);
  if (!dosenRow) return { valid: false, message: 'Data Pembina/Dosen tidak ditemukan.' };
  if (Number(dosenRow.fakultas_id) !== Number(fakultasId)) {
    return { valid: false, message: 'Pembina/Dosen tersebut bukan berasal dari fakultas Anda.' };
  }

  const [[mentorRow]] = await pool.query(
    `SELECT m.id, ps.fakultas_id
     FROM mentor m
     LEFT JOIN program_studi ps ON m.prodi_id = ps.id
     WHERE m.id = ? LIMIT 1`,
    [mentorId]
  );
  if (!mentorRow) return { valid: false, message: 'Data Asisten/Mentor tidak ditemukan.' };
  if (Number(mentorRow.fakultas_id) !== Number(fakultasId)) {
    return { valid: false, message: 'Asisten/Mentor tersebut bukan berasal dari fakultas Anda.' };
  }

  return { valid: true };
}

async function assignMentorToDosen({ periodeId, dosenId, mentorId }) {
  await pool.query(
    `INSERT INTO dosen_mentor_pj (periode_id, dosen_id, mentor_id)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE dosen_id = VALUES(dosen_id)`,
    [periodeId, dosenId, mentorId]
  );
}

async function findDosenByUserId(userId) {
  const [[row]] = await pool.query(
    `SELECT d.*, f.nama_fakultas
     FROM dosen d
     LEFT JOIN fakultas f ON d.fakultas_id = f.id
     WHERE d.user_id = ? LIMIT 1`,
    [userId]
  );
  return row || null;
}

async function findMentorByUserId(userId) {
  const [[row]] = await pool.query(
    'SELECT id, nim, nama_lengkap FROM mentor WHERE user_id = ? LIMIT 1',
    [userId]
  );
  return row || null;
}

async function isStudentMentoredByMentor({ pendaftaranId, mentorId, periodeId }) {
  const [[row]] = await pool.query(
    `SELECT pp.id
     FROM pendaftaran_periode pp
     JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
     JOIN kelompok k ON ak.kelompok_id = k.id
     WHERE pp.id = ? AND pp.periode_id = ? AND k.mentor_id = ?
     LIMIT 1`,
    [pendaftaranId, periodeId, mentorId]
  );
  return Boolean(row);
}

async function getStudentsWithPracticeGrades({
  periodeId,
  dosenIdFilter = null,
  mentorIdFilter = null,
  fakultasIdFilter = null,
  search = ''
}) {
  const conditions = ['pp.periode_id = ?', "pp.status_verifikasi = 'terverifikasi'"];
  const params = [periodeId];

  if (fakultasIdFilter) {
    conditions.push('ps.fakultas_id = ?');
    params.push(fakultasIdFilter);
  }
  if (dosenIdFilter) {
    conditions.push('dmp.dosen_id = ?');
    params.push(dosenIdFilter);
  }
  if (mentorIdFilter) {
    conditions.push('k.mentor_id = ?');
    params.push(mentorIdFilter);
  }
  if (search) {
    conditions.push('(mp.nim LIKE ? OR mp.nama_lengkap LIKE ? OR m.nama_lengkap LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const [students] = await pool.query(
    `SELECT
       pp.id AS pendaftaran_id,
       pp.status_kelulusan,
       pp.nilai_mentor,
       mp.nim,
       mp.nama_lengkap,
       f.kode_fakultas,
       ps.nama_prodi,
       k.id AS kelompok_id,
       k.nama_kelompok,
       m.id AS mentor_id,
       m.nama_lengkap AS mentor_nama,
       d.nama_lengkap AS dosen_nama,
       (SELECT COUNT(*) FROM absensi a JOIN jadwal_pertemuan jp ON a.jadwal_id = jp.id
        WHERE a.pendaftaran_id = pp.id AND a.status_kehadiran = 'hadir') AS total_hadir,
       (SELECT COUNT(*) FROM jadwal_pertemuan jp WHERE jp.kelompok_id = k.id AND jp.status_pertemuan != 'dibatalkan') AS total_sesi,
       (SELECT COUNT(*) FROM log_amalan_yaumi ly
        WHERE ly.pendaftaran_id = pp.id AND ly.responden_role = 'peserta') AS total_yaumi_isi
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
     LEFT JOIN kelompok k ON ak.kelompok_id = k.id
     LEFT JOIN mentor m ON k.mentor_id = m.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = pp.periode_id
     LEFT JOIN dosen d ON dmp.dosen_id = d.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY m.nama_lengkap ASC, mp.nama_lengkap ASC`,
    params
  );

  if (students.length === 0) return [];

  const pendaftaranIds = students.map((s) => s.pendaftaran_id);
  const kelompokIds = [...new Set(students.map((s) => s.kelompok_id).filter(Boolean))];

  const [jpCols] = await pool.query('SHOW COLUMNS FROM jadwal_pertemuan');
  const jpColSet = new Set(jpCols.map((c) => c.Field));
  const topicCol = ['topik_materi', 'materi', 'topik', 'judul', 'deskripsi'].find((c) => jpColSet.has(c));
  const topicExpr = topicCol ? `${topicCol} AS topik_materi` : "'' AS topik_materi";
  const topicExprJoined = topicCol ? `jp.${topicCol} AS topik_materi` : "'' AS topik_materi";
  const statusFilter = jpColSet.has('status_pertemuan') ? "AND status_pertemuan != 'dibatalkan'" : '';

  const jadwalByKelompok = {};
  if (kelompokIds.length > 0) {
    const kPlaceholders = kelompokIds.map(() => '?').join(', ');
    const [jadwalRows] = await pool.query(
      `SELECT id, kelompok_id, pertemuan_ke, ${topicExpr}
       FROM jadwal_pertemuan
       WHERE kelompok_id IN (${kPlaceholders}) ${statusFilter}
       ORDER BY pertemuan_ke ASC`,
      kelompokIds
    );
    for (const j of jadwalRows) {
      if (!jadwalByKelompok[j.kelompok_id]) jadwalByKelompok[j.kelompok_id] = [];
      jadwalByKelompok[j.kelompok_id].push(j);
    }
  }

  const pPlaceholders = pendaftaranIds.map(() => '?').join(', ');
  const [absensiRows] = await pool.query(
    `SELECT
       a.pendaftaran_id,
       a.jadwal_id,
       a.status_kehadiran,
       a.nilai_praktik,
       jp.pertemuan_ke,
       ${topicExprJoined}
     FROM absensi a
     JOIN jadwal_pertemuan jp ON a.jadwal_id = jp.id
     WHERE a.pendaftaran_id IN (${pPlaceholders})
     ORDER BY jp.pertemuan_ke ASC`,
    pendaftaranIds
  );

  const gradesByStudent = {};
  for (const r of absensiRows) {
    if (!gradesByStudent[r.pendaftaran_id]) gradesByStudent[r.pendaftaran_id] = [];
    gradesByStudent[r.pendaftaran_id].push(r);
  }

  return students.map((s) => {
    const pertemuanGrades = gradesByStudent[s.pendaftaran_id] || [];
    const gradedList = pertemuanGrades.filter((g) => g.nilai_praktik !== null);
    const avgPraktik = gradedList.length > 0
      ? Number((gradedList.reduce((acc, g) => acc + Number(g.nilai_praktik), 0) / gradedList.length).toFixed(2))
      : (s.nilai_mentor !== null ? Number(s.nilai_mentor) : null);

    return {
      ...s,
      jadwalOptions: s.kelompok_id ? (jadwalByKelompok[s.kelompok_id] || []) : [],
      pertemuanGrades,
      rataNilaiMentor: avgPraktik
    };
  });
}

async function savePracticeGradePerMeeting({ pendaftaranId, jadwalId, nilaiPraktik }) {
  return withTransaction(async (conn) => {
    await conn.query(
      `INSERT INTO absensi (jadwal_id, pendaftaran_id, status_kehadiran, nilai_praktik)
       VALUES (?, ?, 'hadir', ?)
       ON DUPLICATE KEY UPDATE
         nilai_praktik = VALUES(nilai_praktik)`,
      [jadwalId, pendaftaranId, nilaiPraktik]
    );

    const [[avgRow]] = await conn.query(
      `SELECT ROUND(AVG(nilai_praktik), 2) AS avg_nilai
       FROM absensi
       WHERE pendaftaran_id = ? AND nilai_praktik IS NOT NULL`,
      [pendaftaranId]
    );

    const rataMentor = avgRow && avgRow.avg_nilai !== null ? Number(avgRow.avg_nilai) : nilaiPraktik;

    await conn.query(
      'UPDATE pendaftaran_periode SET nilai_mentor = ? WHERE id = ?',
      [rataMentor, pendaftaranId]
    );

    return rataMentor;
  });
}

module.exports = {
  getAllDosenWithMappings,
  getAvailableMentorsForAssignment,
  getFakultasOptions,
  createDosenAccount,
  verifyDosenAndMentorScope,
  assignMentorToDosen,
  findDosenByUserId,
  findMentorByUserId,
  isStudentMentoredByMentor,
  getStudentsWithPracticeGrades,
  savePracticeGradePerMeeting
};