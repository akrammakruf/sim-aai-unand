const crypto = require('crypto');
const { pool, withTransaction } = require('../../core/config/database');

async function getGroupingReadinessStats(periodeId, fakultasId = null) {
  const fCondPeserta = fakultasId ? 'AND ps.fakultas_id = ?' : '';
  const fParamsPeserta = fakultasId ? [periodeId, fakultasId] : [periodeId];

  const [[unassigned]] = await pool.query(
    `SELECT
       SUM(CASE WHEN mp.jenis_kelamin = 'L' THEN 1 ELSE 0 END) AS ikhwan_belum,
       SUM(CASE WHEN mp.jenis_kelamin = 'P' THEN 1 ELSE 0 END) AS akhwat_belum
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
     WHERE pp.periode_id = ?
       AND pp.status_verifikasi = 'terverifikasi'
       AND ak.id IS NULL
       ${fCondPeserta}`,
    fParamsPeserta
  );

  const fCondMentor = fakultasId ? 'WHERE ps.fakultas_id = ?' : '';
  const fParamsMentor = fakultasId ? [fakultasId] : [];

  const [[mentors]] = await pool.query(
    `SELECT
       SUM(CASE WHEN m.jenis_kelamin = 'L' AND m.status_aktif = 1 THEN 1 ELSE 0 END) AS mentor_ikhwan,
       SUM(CASE WHEN m.jenis_kelamin = 'P' AND m.status_aktif = 1 THEN 1 ELSE 0 END) AS mentor_akhwat,
       SUM(CASE WHEN m.jenis_kelamin = 'L' AND m.status_aktif = 1 THEN m.kapasitas_maks ELSE 0 END) AS kuota_ikhwan,
       SUM(CASE WHEN m.jenis_kelamin = 'P' AND m.status_aktif = 1 THEN m.kapasitas_maks ELSE 0 END) AS kuota_akhwat
     FROM mentor m
     JOIN program_studi ps ON m.prodi_id = ps.id
     ${fCondMentor}`,
    fParamsMentor
  );

  return {
    ikhwanBelum: Number(unassigned.ikhwan_belum) || 0,
    akhwatBelum: Number(unassigned.akhwat_belum) || 0,
    mentorIkhwan: Number(mentors.mentor_ikhwan) || 0,
    mentorAkhwat: Number(mentors.mentor_akhwat) || 0,
    kuotaIkhwan: Number(mentors.kuota_ikhwan) || 0,
    kuotaAkhwat: Number(mentors.kuota_akhwat) || 0
  };
}

async function findKelompokList({
  periodeId,
  fakultasIdFilter = null,
  pembinaUserIdFilter = null,
  mentorIdFilter = null,
  pesertaIdFilter = null,
  kategoriGender = '',
  search = ''
}) {
  const conditions = ['k.periode_id = ?'];
  const params = [periodeId];

  if (fakultasIdFilter) {
    conditions.push('COALESCE(ps_k.fakultas_id, ps_m.fakultas_id) = ?');
    params.push(fakultasIdFilter);
  }
  if (pembinaUserIdFilter) {
    conditions.push('(k.pembina_id = ? OR m.pembina_id = ? OR u_m.pembina_id = ? OR d.user_id = ?)');
    params.push(pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter);
  }
  if (mentorIdFilter) {
    conditions.push('k.mentor_id = ?');
    params.push(mentorIdFilter);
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
  if (kategoriGender) {
    conditions.push('k.kategori_gender = ?');
    params.push(kategoriGender);
  }
  if (search) {
    conditions.push('(k.nama_kelompok LIKE ? OR m.nama_lengkap LIKE ? OR m.nim LIKE ? OR ps_k.nama_prodi LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }

  const [rows] = await pool.query(
    `SELECT
       k.id,
       k.nama_kelompok,
       k.kategori_gender,
       k.kapasitas,
       k.prodi_id,
       k.pembina_id,
       ps_k.nama_prodi,
       COALESCE(f_k.kode_fakultas, f_m.kode_fakultas) AS kode_fakultas,
       COALESCE(d.nama_lengkap, u_p.username) AS pembina_username,
       m.id AS mentor_id,
       m.nim AS mentor_nim,
       m.nama_lengkap AS mentor_nama,
       m.no_hp AS mentor_hp,
       (SELECT COUNT(*) FROM anggota_kelompok ak WHERE ak.kelompok_id = k.id AND ak.status_keanggotaan = 'aktif') AS jumlah_anggota,
       (SELECT COUNT(*) FROM jadwal_pertemuan jp WHERE jp.kelompok_id = k.id) AS total_jadwal
     FROM kelompok k
     JOIN mentor m ON k.mentor_id = m.id
     JOIN users u_m ON m.user_id = u_m.id
     JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     JOIN fakultas f_m ON ps_m.fakultas_id = f_m.id
     LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
     LEFT JOIN fakultas f_k ON ps_k.fakultas_id = f_k.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     LEFT JOIN dosen d ON dmp.dosen_id = d.id
     LEFT JOIN users u_p ON COALESCE(k.pembina_id, m.pembina_id, u_m.pembina_id) = u_p.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY kode_fakultas ASC, k.kategori_gender ASC, k.nama_kelompok ASC`,
    params
  );

  return rows;
}

async function findKelompokDetailById(kelompokId) {
  const [[kelompok]] = await pool.query(
    `SELECT
       k.*,
       m.nim AS mentor_nim,
       m.nama_lengkap AS mentor_nama,
       m.jenis_kelamin AS mentor_gender,
       m.no_hp AS mentor_hp,
       m.pembina_id AS mentor_pembina_id,
       u.id AS mentor_user_id,
       u.email AS mentor_email,
       u.pembina_id AS mentor_user_pembina_id,
       d.user_id AS dmp_pembina_user_id,
       COALESCE(ps_k.nama_prodi, ps.nama_prodi) AS mentor_prodi,
       COALESCE(f_k.id, f.id) AS fakultas_id,
       COALESCE(f_k.kode_fakultas, f.kode_fakultas) AS mentor_fakultas,
       COALESCE(d.nama_lengkap, u_p.username) AS pembina_username
     FROM kelompok k
     JOIN mentor m ON k.mentor_id = m.id
     JOIN users u ON m.user_id = u.id
     JOIN program_studi ps ON m.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
     LEFT JOIN fakultas f_k ON ps_k.fakultas_id = f_k.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     LEFT JOIN dosen d ON dmp.dosen_id = d.id
     LEFT JOIN users u_p ON COALESCE(k.pembina_id, m.pembina_id, u.pembina_id) = u_p.id
     WHERE k.id = ? LIMIT 1`,
    [kelompokId]
  );

  if (!kelompok) return null;

  const [anggota] = await pool.query(
    `SELECT
       ak.id AS anggota_id,
       ak.pendaftaran_id,
       ak.tanggal_gabung,
       pp.jawaban_semua_agama,
       pp.jawaban_jilbab,
       pp.alasan_jilbab,
       mp.id AS peserta_id,
       mp.nim,
       mp.nama_lengkap,
       mp.angkatan,
       mp.no_hp,
       u.id AS user_id,
       u.email,
       ps.nama_prodi,
       f.kode_fakultas
     FROM anggota_kelompok ak
     JOIN pendaftaran_periode pp ON ak.pendaftaran_id = pp.id
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN users u ON mp.user_id = u.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     WHERE ak.kelompok_id = ? AND ak.status_keanggotaan = 'aktif'
     ORDER BY mp.nama_lengkap ASC`,
    [kelompokId]
  );

  return { kelompok, anggota };
}

async function getActiveMentorsByGender(jenisKelamin, periodeId, fakultasId = null) {
  const fCond = fakultasId ? 'AND ps.fakultas_id = ?' : '';
  const params = fakultasId ? [periodeId, jenisKelamin, fakultasId] : [periodeId, jenisKelamin];

  const [rows] = await pool.query(
    `SELECT
       m.id,
       m.user_id,
       m.pembina_id,
       m.nim,
       m.nama_lengkap,
       m.no_hp,
       m.kapasitas_maks,
       u.email,
       ps.nama_prodi,
       f.kode_fakultas,
       (SELECT COUNT(*)
        FROM anggota_kelompok ak
        JOIN kelompok k ON ak.kelompok_id = k.id
        WHERE k.mentor_id = m.id AND k.periode_id = ? AND ak.status_keanggotaan = 'aktif') AS beban_saat_ini
     FROM mentor m
     JOIN users u ON m.user_id = u.id
     JOIN program_studi ps ON m.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     WHERE m.jenis_kelamin = ? AND m.status_aktif = 1 ${fCond}
     ORDER BY beban_saat_ini ASC, m.id ASC`,
    params
  );
  return rows;
}

/**
 * Auto-Grouping berbasis 1 Prodi + 1 Dosen Agama (Pembina) + Pemisahan Ikhwan/Akhwat
 */
async function executeAutoGroupingTransaction(periodeId, targetGroupSize, fakultasId = null) {
  return withTransaction(async (conn) => {
    const fCond = fakultasId ? 'AND ps.fakultas_id = ?' : '';
    const fParams = fakultasId ? [periodeId, fakultasId] : [periodeId];

    const [unassignedRows] = await conn.query(
      `SELECT
         pp.id AS pendaftaran_id,
         mp.id AS peserta_id,
         mp.nim,
         mp.nama_lengkap,
         mp.jenis_kelamin,
         mp.prodi_id,
         mp.no_hp,
         ps.nama_prodi,
         f.kode_fakultas,
         u.id AS user_id,
         u.email
       FROM pendaftaran_periode pp
       JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
       JOIN program_studi ps ON mp.prodi_id = ps.id
       JOIN fakultas f ON ps.fakultas_id = f.id
       JOIN users u ON mp.user_id = u.id
       LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
       WHERE pp.periode_id = ?
         AND pp.status_verifikasi = 'terverifikasi'
         AND ak.id IS NULL
         ${fCond}
       ORDER BY mp.prodi_id ASC, mp.angkatan ASC, mp.nim ASC
       FOR UPDATE`,
      fParams
    );

    if (unassignedRows.length === 0) {
      const err = new Error('Seluruh peserta terverifikasi pada lingkup ini sudah memiliki kelompok.');
      err.isBusinessError = true;
      throw err;
    }

    const prodiGenderMap = new Map();
    for (const row of unassignedRows) {
      const key = `${row.prodi_id}:${row.jenis_kelamin}`;
      if (!prodiGenderMap.has(key)) {
        prodiGenderMap.set(key, []);
      }
      prodiGenderMap.get(key).push(row);
    }

    const notificationsToSend = [];
    let totalAssigned = 0;
    let totalNewGroups = 0;

    for (const [, poolPeserta] of prodiGenderMap.entries()) {
      const sample = poolPeserta[0];
      const genderCode = sample.jenis_kelamin;
      const catLabel = genderCode === 'L' ? 'Ikhwan' : 'Akhwat';
      const prefix = genderCode === 'L' ? 'IKH' : 'AKH';

      const [mentors] = await conn.query(
        `SELECT m.id, m.user_id, COALESCE(d.user_id, m.pembina_id, u.pembina_id) AS pembina_id,
                m.nama_lengkap, m.kapasitas_maks, u.email
         FROM mentor m
         JOIN users u ON m.user_id = u.id
         JOIN program_studi ps ON m.prodi_id = ps.id
         LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = ?
         LEFT JOIN dosen d ON dmp.dosen_id = d.id
         WHERE m.jenis_kelamin = ? AND m.status_aktif = 1
           ${fakultasId ? 'AND ps.fakultas_id = ?' : ''}
         ORDER BY (m.prodi_id = ?) DESC, m.id ASC`,
        fakultasId ? [periodeId, genderCode, fakultasId, sample.prodi_id] : [periodeId, genderCode, sample.prodi_id]
      );

      if (mentors.length === 0) {
        const err = new Error(`Tidak ada Asisten (Mentor) aktif untuk kategori ${catLabel} pada lingkup fakultas ini.`);
        err.isBusinessError = true;
        throw err;
      }

      const [existingGroups] = await conn.query(
        `SELECT
           k.id,
           k.mentor_id,
           k.nama_kelompok,
           k.kapasitas,
           m.nama_lengkap AS mentor_nama,
           m.user_id AS mentor_user_id,
           u.email AS mentor_email,
           (SELECT COUNT(*) FROM anggota_kelompok ak WHERE ak.kelompok_id = k.id AND ak.status_keanggotaan = 'aktif') AS member_count
         FROM kelompok k
         JOIN mentor m ON k.mentor_id = m.id
         JOIN users u ON m.user_id = u.id
         WHERE k.periode_id = ? AND k.kategori_gender = ? AND k.prodi_id = ?
         ORDER BY k.id ASC`,
        [periodeId, catLabel, sample.prodi_id]
      );

      const groupBuckets = existingGroups.map((g) => ({
        id: g.id,
        nama_kelompok: g.nama_kelompok,
        mentor_id: g.mentor_id,
        mentor_nama: g.mentor_nama,
        mentor_user_id: g.mentor_user_id,
        mentor_email: g.mentor_email,
        kapasitas: Number(g.kapasitas),
        count: Number(g.member_count),
        newMembers: []
      }));

      let availableSlots = groupBuckets.reduce((sum, g) => sum + Math.max(g.kapasitas - g.count, 0), 0);

      const [[countRow]] = await conn.query(
        'SELECT COUNT(*) AS cnt FROM kelompok WHERE periode_id = ? AND kategori_gender = ?',
        [periodeId, catLabel]
      );
      let seqNumber = Number(countRow.cnt) + 1;
      let mentorCursor = seqNumber % mentors.length;

      while (availableSlots < poolPeserta.length) {
        const chosenMentor = mentors[mentorCursor % mentors.length];
        const groupCapacity = Math.min(Number(chosenMentor.kapasitas_maks) || 15, targetGroupSize);
        const shortProdi = sample.nama_prodi.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase();
        const namaKelompok = `${sample.kode_fakultas}-${shortProdi}-${prefix}${String(seqNumber).padStart(2, '0')}`;

        const [insKelompok] = await conn.query(
          `INSERT INTO kelompok (periode_id, prodi_id, mentor_id, pembina_id, nama_kelompok, kategori_gender, kapasitas)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            periodeId,
            sample.prodi_id,
            chosenMentor.id,
            chosenMentor.pembina_id || null,
            namaKelompok,
            catLabel,
            groupCapacity
          ]
        );

        groupBuckets.push({
          id: insKelompok.insertId,
          nama_kelompok: namaKelompok,
          mentor_id: chosenMentor.id,
          mentor_nama: chosenMentor.nama_lengkap,
          mentor_user_id: chosenMentor.user_id,
          mentor_email: chosenMentor.email,
          kapasitas: groupCapacity,
          count: 0,
          newMembers: []
        });

        availableSlots += groupCapacity;
        seqNumber += 1;
        mentorCursor += 1;
        totalNewGroups += 1;
      }

      for (const peserta of poolPeserta) {
        groupBuckets.sort((a, b) => a.count - b.count || a.id - b.id);
        const targetBucket = groupBuckets.find((b) => b.count < b.kapasitas);

        await conn.query(
          `INSERT INTO anggota_kelompok (kelompok_id, pendaftaran_id, tanggal_gabung, status_keanggotaan)
           VALUES (?, ?, CURDATE(), 'aktif')`,
          [targetBucket.id, peserta.pendaftaran_id]
        );

        targetBucket.count += 1;
        targetBucket.newMembers.push(peserta);
        totalAssigned += 1;

        notificationsToSend.push({
          userId: peserta.user_id,
          email: peserta.email,
          no_hp: peserta.no_hp,
          judul: `Penetapan Kelompok ${targetBucket.nama_kelompok}`,
          pesan: `Anda telah ditempatkan pada kelompok ${targetBucket.nama_kelompok} (${catLabel} - ${sample.nama_prodi}) bersama Asisten ${targetBucket.mentor_nama}.`,
          tipe: 'kelompok',
          tautanUrl: `/kelompok/${targetBucket.id}`
        });
      }
    }

    return {
      totalAssigned,
      totalNewGroups,
      notificationsToSend
    };
  });
}

async function createManualKelompok({ periodeId, mentorId, prodiId, pembinaId, namaKelompok, fakultasIdFilter = null }) {
  return withTransaction(async (conn) => {
    const [[mentor]] = await conn.query(
      `SELECT m.id, m.user_id, m.prodi_id, m.pembina_id, m.jenis_kelamin, m.kapasitas_maks, m.status_aktif, m.no_hp,
              ps.fakultas_id AS mentor_fakultas_id, u.email
       FROM mentor m
       JOIN users u ON m.user_id = u.id
       JOIN program_studi ps ON m.prodi_id = ps.id
       WHERE m.id = ? LIMIT 1`,
      [mentorId]
    );
    if (!mentor || mentor.status_aktif !== 1) {
      const err = new Error('Asisten (Mentor) tidak ditemukan atau berstatus nonaktif.');
      err.isBusinessError = true;
      throw err;
    }

    if (fakultasIdFilter && Number(mentor.mentor_fakultas_id) !== Number(fakultasIdFilter)) {
      const err = new Error('Asisten (Mentor) yang dipilih berasal dari luar fakultas Anda.');
      err.isBusinessError = true;
      throw err;
    }

    const kategoriGender = mentor.jenis_kelamin === 'L' ? 'Ikhwan' : 'Akhwat';
    const resolvedProdiId = prodiId || mentor.prodi_id;

    if (fakultasIdFilter && resolvedProdiId) {
      const [[prodiRow]] = await conn.query(
        'SELECT fakultas_id FROM program_studi WHERE id = ? LIMIT 1',
        [resolvedProdiId]
      );
      if (prodiRow && Number(prodiRow.fakultas_id) !== Number(fakultasIdFilter)) {
        const err = new Error('Program studi tujuan berada di luar lingkup fakultas Anda.');
        err.isBusinessError = true;
        throw err;
      }
    }

    const resolvedPembinaId = pembinaId || mentor.pembina_id || null;

    const [res] = await conn.query(
      `INSERT INTO kelompok (periode_id, prodi_id, mentor_id, pembina_id, nama_kelompok, kategori_gender, kapasitas)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [periodeId, resolvedProdiId, mentor.id, resolvedPembinaId, namaKelompok, kategoriGender, mentor.kapasitas_maks]
    );

    return {
      kelompokId: res.insertId,
      mentorUserId: mentor.user_id,
      mentorEmail: mentor.email,
      mentorHp: mentor.no_hp,
      kategoriGender
    };
  });
}

async function moveMemberTransaction({ anggotaId, targetKelompokId, fakultasIdFilter = null }) {
  return withTransaction(async (conn) => {
    const [[current]] = await conn.query(
      `SELECT
         ak.id AS anggota_id,
         ak.kelompok_id AS old_kelompok_id,
         ak.pendaftaran_id,
         k_old.nama_kelompok AS old_kelompok_nama,
         k_old.kategori_gender AS old_gender,
         k_old.periode_id,
         COALESCE(ps_old.fakultas_id, ps_m_old.fakultas_id) AS old_fakultas_id,
         mp.nim,
         mp.nama_lengkap,
         mp.no_hp,
         u.id AS user_id,
         u.email
       FROM anggota_kelompok ak
       JOIN kelompok k_old ON ak.kelompok_id = k_old.id
       JOIN mentor m_old ON k_old.mentor_id = m_old.id
       JOIN program_studi ps_m_old ON m_old.prodi_id = ps_m_old.id
       LEFT JOIN program_studi ps_old ON k_old.prodi_id = ps_old.id
       JOIN pendaftaran_periode pp ON ak.pendaftaran_id = pp.id
       JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
       JOIN users u ON mp.user_id = u.id
       WHERE ak.id = ? AND ak.status_keanggotaan = 'aktif'
       FOR UPDATE`,
      [anggotaId]
    );

    if (!current) {
      const err = new Error('Data keanggotaan tidak ditemukan.');
      err.isBusinessError = true;
      throw err;
    }

    if (fakultasIdFilter && Number(current.old_fakultas_id) !== Number(fakultasIdFilter)) {
      const err = new Error('Akses ditolak: Kelompok asal berada di luar fakultas Anda.');
      err.isBusinessError = true;
      throw err;
    }

    const [[target]] = await conn.query(
      `SELECT
         k.id,
         k.nama_kelompok,
         k.kategori_gender,
         k.periode_id,
         k.kapasitas,
         COALESCE(ps_t.fakultas_id, ps_m_t.fakultas_id) AS target_fakultas_id,
         m.nama_lengkap AS mentor_nama,
         (SELECT COUNT(*) FROM anggota_kelompok ak2 WHERE ak2.kelompok_id = k.id AND ak2.status_keanggotaan = 'aktif') AS member_count
       FROM kelompok k
       JOIN mentor m ON k.mentor_id = m.id
       JOIN program_studi ps_m_t ON m.prodi_id = ps_m_t.id
       LEFT JOIN program_studi ps_t ON k.prodi_id = ps_t.id
       WHERE k.id = ?
       FOR UPDATE`,
      [targetKelompokId]
    );

    if (!target || target.periode_id !== current.periode_id) {
      const err = new Error('Kelompok tujuan tidak valid.');
      err.isBusinessError = true;
      throw err;
    }
    if (fakultasIdFilter && Number(target.target_fakultas_id) !== Number(fakultasIdFilter)) {
      const err = new Error('Akses ditolak: Kelompok tujuan berada di luar fakultas Anda.');
      err.isBusinessError = true;
      throw err;
    }
    if (target.kategori_gender !== current.old_gender) {
      const err = new Error(`Pelanggaran aturan gender: Peserta ${current.old_gender} hanya dapat dipindahkan ke kelompok ${current.old_gender}.`);
      err.isBusinessError = true;
      throw err;
    }
    if (target.id === current.old_kelompok_id) {
      const err = new Error('Peserta sudah berada di kelompok tersebut.');
      err.isBusinessError = true;
      throw err;
    }
    if (Number(target.member_count) >= Number(target.kapasitas)) {
      const err = new Error(`Kelompok tujuan ${target.nama_kelompok} sudah mencapai kapasitas maksimal (${target.kapasitas} orang).`);
      err.isBusinessError = true;
      throw err;
    }

    await conn.query(
      'UPDATE anggota_kelompok SET kelompok_id = ?, tanggal_gabung = CURDATE() WHERE id = ?',
      [target.id, current.anggota_id]
    );

    return { current, target };
  });
}

async function changeGroupMentorTransaction({ kelompokId, newMentorId, fakultasIdFilter = null }) {
  return withTransaction(async (conn) => {
    const [[kelompok]] = await conn.query(
      `SELECT k.id, k.nama_kelompok, k.kategori_gender, k.mentor_id AS old_mentor_id,
              COALESCE(ps_k.fakultas_id, ps_m.fakultas_id) AS group_fakultas_id,
              m.nama_lengkap AS old_mentor_nama
       FROM kelompok k
       JOIN mentor m ON k.mentor_id = m.id
       JOIN program_studi ps_m ON m.prodi_id = ps_m.id
       LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
       WHERE k.id = ?
       FOR UPDATE`,
      [kelompokId]
    );

    if (!kelompok) {
      const err = new Error('Kelompok tidak ditemukan.');
      err.isBusinessError = true;
      throw err;
    }

    if (fakultasIdFilter && Number(kelompok.group_fakultas_id) !== Number(fakultasIdFilter)) {
      const err = new Error('Akses ditolak: Kelompok ini berada di luar fakultas Anda.');
      err.isBusinessError = true;
      throw err;
    }

    const [[newMentor]] = await conn.query(
      `SELECT m.id, m.user_id, m.nama_lengkap, m.jenis_kelamin, m.status_aktif, m.no_hp,
              ps.fakultas_id AS new_mentor_fakultas_id, u.email
       FROM mentor m
       JOIN users u ON m.user_id = u.id
       JOIN program_studi ps ON m.prodi_id = ps.id
       WHERE m.id = ?`,
      [newMentorId]
    );

    if (!newMentor || newMentor.status_aktif !== 1) {
      const err = new Error('Asisten pengganti tidak ditemukan atau tidak aktif.');
      err.isBusinessError = true;
      throw err;
    }

    if (fakultasIdFilter && Number(newMentor.new_mentor_fakultas_id) !== Number(fakultasIdFilter)) {
      const err = new Error('Akses ditolak: Asisten pengganti berasal dari luar fakultas Anda.');
      err.isBusinessError = true;
      throw err;
    }

    const expectedGender = kelompok.kategori_gender === 'Ikhwan' ? 'L' : 'P';
    if (newMentor.jenis_kelamin !== expectedGender) {
      const err = new Error(`Kelompok ${kelompok.kategori_gender} wajib dibina oleh asisten ${kelompok.kategori_gender}.`);
      err.isBusinessError = true;
      throw err;
    }

    await conn.query(
      'UPDATE kelompok SET mentor_id = ? WHERE id = ?',
      [newMentor.id, kelompok.id]
    );

    return { kelompok, newMentor };
  });
}

// =========================================================================
// LINK PENDATAAN & UNGGAH PENGELOMPOKAN PER FAKULTAS (ADMIN FAKULTAS & M3)
// =========================================================================
async function getFakultasGroupingLinks(periodeId, fakultasIdFilter = null) {
  const fCond = fakultasIdFilter ? 'WHERE f.id = ?' : '';
  const params = fakultasIdFilter ? [periodeId, fakultasIdFilter] : [periodeId];

  const [rows] = await pool.query(
    `SELECT
       f.id AS fakultas_id,
       f.kode_fakultas,
       f.nama_fakultas,
       gl.id AS link_id,
       gl.token_akses,
       gl.judul_tautan,
       gl.batas_waktu,
       gl.is_active,
       gl.created_at
     FROM fakultas f
     LEFT JOIN fakultas_grouping_links gl
       ON gl.fakultas_id = f.id AND gl.periode_id = ?
     ${fCond}
     ORDER BY f.kode_fakultas ASC`,
    params
  );
  return rows;
}

async function upsertFakultasGroupingLink({ periodeId, fakultasId, judulTautan, batasWaktu, createdBy }) {
  const [[fak]] = await pool.query('SELECT id, kode_fakultas, nama_fakultas FROM fakultas WHERE id = ? LIMIT 1', [fakultasId]);
  if (!fak) {
    const err = new Error('Fakultas tidak ditemukan.');
    err.isBusinessError = true;
    throw err;
  }

  const token = crypto.randomBytes(16).toString('hex');
  const title = String(judulTautan || '').trim() || `Pendataan Pengelompokan AAI - ${fak.nama_fakultas}`;

  await pool.query(
    `INSERT INTO fakultas_grouping_links (periode_id, fakultas_id, token_akses, judul_tautan, batas_waktu, is_active, created_by)
     VALUES (?, ?, ?, ?, ?, 1, ?)
     ON DUPLICATE KEY UPDATE
       token_akses = VALUES(token_akses),
       judul_tautan = VALUES(judul_tautan),
       batas_waktu = VALUES(batas_waktu),
       is_active = 1`,
    [periodeId, fakultasId, token, title, batasWaktu || null, createdBy || null]
  );

  return { token, fakultas: fak };
}

async function getGroupingLinkDetailByToken(token) {
  const [[linkRow]] = await pool.query(
    `SELECT
       gl.*,
       f.kode_fakultas,
       f.nama_fakultas,
       pa.tahun_ajaran,
       pa.semester,
       pa.status AS status_periode
     FROM fakultas_grouping_links gl
     JOIN fakultas f ON gl.fakultas_id = f.id
     JOIN periode_akademik pa ON gl.periode_id = pa.id
     WHERE gl.token_akses = ? LIMIT 1`,
    [token]
  );

  if (!linkRow) return null;

  const [prodiList] = await pool.query(
    'SELECT id, nama_prodi FROM program_studi WHERE fakultas_id = ? ORDER BY nama_prodi ASC',
    [linkRow.fakultas_id]
  );

  const [pembinaList] = await pool.query(
    `SELECT u.id, u.username, u.email
     FROM users u
     JOIN roles r ON u.role_id = r.id
     WHERE r.kode_role IN ('pembina', 'dosen') AND u.is_active = 1
     ORDER BY u.username ASC`
  );

  const [asistenList] = await pool.query(
    `SELECT m.id, m.nim, m.nama_lengkap, m.jenis_kelamin, ps.nama_prodi
     FROM mentor m
     JOIN program_studi ps ON m.prodi_id = ps.id
     WHERE ps.fakultas_id = ? AND m.status_aktif = 1
     ORDER BY m.jenis_kelamin ASC, m.nama_lengkap ASC`,
    [linkRow.fakultas_id]
  );

  return { linkRow, prodiList, pembinaList, asistenList };
}

async function processFacultyGroupingCsv(linkRow, csvRecords) {
  return withTransaction(async (conn) => {
    let assignedCount = 0;
    let createdGroups = 0;
    const errors = [];

    const groupMetaMap = new Map();
    for (let i = 0; i < csvRecords.length; i += 1) {
      const rec = csvRecords[i];
      const lineNum = i + 2;
      const gName = String(rec.nama_kelompok || '').trim();
      const prodiId = parseInt(rec.prodi_id, 10);
      const pembinaUsername = String(rec.nip_pembina || '').trim();

      if (!gName || !prodiId) {
        errors.push(`Baris ${lineNum}: nama_kelompok dan prodi_id wajib diisi.`);
        continue;
      }

      if (!groupMetaMap.has(gName)) {
        groupMetaMap.set(gName, { prodiId, pembinaUsername });
      } else {
        const prev = groupMetaMap.get(gName);
        if (prev.prodiId !== prodiId) {
          errors.push(`Baris ${lineNum}: Kelompok "${gName}" melanggar aturan 1 Prodi (ditemukan prodi_id berbeda).`);
        }
        if (prev.pembinaUsername !== pembinaUsername) {
          errors.push(`Baris ${lineNum}: Kelompok "${gName}" melanggar aturan 1 Dosen Agama/Pembina (NIP berbeda).`);
        }
      }
    }

    if (errors.length > 0) {
      const err = new Error(errors.slice(0, 5).join(' | '));
      err.isBusinessError = true;
      throw err;
    }

    for (let i = 0; i < csvRecords.length; i += 1) {
      const rec = csvRecords[i];
      const lineNum = i + 2;
      const nimPeserta = String(rec.nim || '').trim().toUpperCase();
      const prodiId = parseInt(rec.prodi_id, 10);
      const namaKelompok = String(rec.nama_kelompok || '').trim();
      const nimAsisten = String(rec.nim_asisten || '').trim().toUpperCase();
      const nipPembina = String(rec.nip_pembina || '').trim();

      if (!nimPeserta || !nimAsisten) {
        errors.push(`Baris ${lineNum}: NIM peserta dan NIM asisten wajib diisi.`);
        continue;
      }

      const [[prodi]] = await conn.query(
        'SELECT id FROM program_studi WHERE id = ? AND fakultas_id = ? LIMIT 1',
        [prodiId, linkRow.fakultas_id]
      );
      if (!prodi) {
        errors.push(`Baris ${lineNum}: prodi_id ${prodiId} bukan bagian dari ${linkRow.kode_fakultas}.`);
        continue;
      }

      const [[daftar]] = await conn.query(
        `SELECT pp.id AS pendaftaran_id, mp.jenis_kelamin, mp.prodi_id
         FROM pendaftaran_periode pp
         JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
         WHERE mp.nim = ? AND pp.periode_id = ? LIMIT 1`,
        [nimPeserta, linkRow.periode_id]
      );
      if (!daftar) {
        errors.push(`Baris ${lineNum}: Mahasiswa NIM ${nimPeserta} belum terdaftar pada periode ini.`);
        continue;
      }
      if (Number(daftar.prodi_id) !== prodiId) {
        errors.push(`Baris ${lineNum}: Prodi NIM ${nimPeserta} tidak sesuai dengan prodi_id ${prodiId}.`);
        continue;
      }

      const [[mentor]] = await conn.query(
        'SELECT id, jenis_kelamin, kapasitas_maks, pembina_id FROM mentor WHERE nim = ? AND status_aktif = 1 LIMIT 1',
        [nimAsisten]
      );
      if (!mentor) {
        errors.push(`Baris ${lineNum}: Asisten NIM ${nimAsisten} tidak ditemukan/nonaktif.`);
        continue;
      }
      if (mentor.jenis_kelamin !== daftar.jenis_kelamin) {
        errors.push(`Baris ${lineNum}: Gender peserta ${nimPeserta} tidak sama dengan Asisten ${nimAsisten}.`);
        continue;
      }

      let pembinaUserId = mentor.pembina_id || null;
      if (nipPembina) {
        const [[pembinaRow]] = await conn.query(
          `SELECT u.id FROM users u JOIN roles r ON u.role_id = r.id
           WHERE u.username = ? AND r.kode_role IN ('pembina', 'dosen') LIMIT 1`,
          [nipPembina]
        );
        if (!pembinaRow) {
          errors.push(`Baris ${lineNum}: Pembina/Dosen Agama "${nipPembina}" tidak ditemukan.`);
          continue;
        }
        pembinaUserId = pembinaRow.id;
      }

      const kategoriGender = daftar.jenis_kelamin === 'L' ? 'Ikhwan' : 'Akhwat';

      let [[kelompok]] = await conn.query(
        'SELECT id FROM kelompok WHERE periode_id = ? AND nama_kelompok = ? LIMIT 1',
        [linkRow.periode_id, namaKelompok]
      );

      if (!kelompok) {
        const [insG] = await conn.query(
          `INSERT INTO kelompok (periode_id, prodi_id, mentor_id, pembina_id, nama_kelompok, kategori_gender, kapasitas)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [linkRow.periode_id, prodiId, mentor.id, pembinaUserId, namaKelompok, kategoriGender, mentor.kapasitas_maks || 15]
        );
        kelompok = { id: insG.insertId };
        createdGroups += 1;
      }

      await conn.query(
        "UPDATE pendaftaran_periode SET status_verifikasi = 'terverifikasi' WHERE id = ?",
        [daftar.pendaftaran_id]
      );

      await conn.query(
        'DELETE FROM anggota_kelompok WHERE pendaftaran_id = ? AND status_keanggotaan = "aktif"',
        [daftar.pendaftaran_id]
      );

      await conn.query(
        `INSERT INTO anggota_kelompok (kelompok_id, pendaftaran_id, tanggal_gabung, status_keanggotaan)
         VALUES (?, ?, CURDATE(), 'aktif')`,
        [kelompok.id, daftar.pendaftaran_id]
      );

      assignedCount += 1;
    }

    if (errors.length > 0) {
      const err = new Error(errors.slice(0, 5).join(' | '));
      err.isBusinessError = true;
      throw err;
    }

    return { assignedCount, createdGroups };
  });
}

module.exports = {
  getGroupingReadinessStats,
  findKelompokList,
  findKelompokDetailById,
  getActiveMentorsByGender,
  executeAutoGroupingTransaction,
  createManualKelompok,
  moveMemberTransaction,
  changeGroupMentorTransaction,
  getFakultasGroupingLinks,
  upsertFakultasGroupingLink,
  getGroupingLinkDetailByToken,
  processFacultyGroupingCsv
};