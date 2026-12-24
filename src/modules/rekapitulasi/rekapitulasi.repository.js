const { pool, withTransaction } = require('../../core/config/database');

async function getFilterOptions({
  periodeId,
  fakultasIdFilter = null,
  pembinaUserIdFilter = null,
  mentorIdFilter = null
}) {
  const kConditions = ['k.periode_id = ?'];
  const kParams = [periodeId];

  if (fakultasIdFilter) {
    kConditions.push('COALESCE(ps_k.fakultas_id, ps_m.fakultas_id) = ?');
    kParams.push(fakultasIdFilter);
  }
  if (pembinaUserIdFilter) {
    kConditions.push('(k.pembina_id = ? OR m.pembina_id = ? OR u_m.pembina_id = ? OR d.user_id = ?)');
    kParams.push(pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter, pembinaUserIdFilter);
  }
  if (mentorIdFilter) {
    kConditions.push('k.mentor_id = ?');
    kParams.push(mentorIdFilter);
  }

  const [kelompokList] = await pool.query(
    `SELECT k.id, k.nama_kelompok, k.kategori_gender, m.nama_lengkap AS mentor_nama
     FROM kelompok k
     JOIN mentor m ON k.mentor_id = m.id
     JOIN users u_m ON m.user_id = u_m.id
     JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     LEFT JOIN dosen d ON dmp.dosen_id = d.id
     WHERE ${kConditions.join(' AND ')}
     ORDER BY k.kategori_gender ASC, k.nama_kelompok ASC`,
    kParams
  );

  const [fakultasList] = await pool.query(
    `SELECT id, kode_fakultas, nama_fakultas
     FROM fakultas
     ${fakultasIdFilter ? 'WHERE id = ?' : ''}
     ORDER BY kode_fakultas ASC`,
    fakultasIdFilter ? [fakultasIdFilter] : []
  );

  return { kelompokList, fakultasList };
}

async function getPesertaRekapList({
  periodeId,
  fakultasIdFilter = null,
  pembinaUserIdFilter = null,
  mentorIdFilter = null,
  pesertaIdFilter = null,
  kelompokId = '',
  fakultasId = '',
  statusKelulusan = '',
  search = ''
}) {
  const conditions = ['pp.periode_id = ?', "pp.status_verifikasi = 'terverifikasi'"];
  const params = [periodeId];

  if (fakultasIdFilter) {
    conditions.push('f.id = ?');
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
    conditions.push('mp.id = ?');
    params.push(pesertaIdFilter);
  }
  if (kelompokId) {
    conditions.push('k.id = ?');
    params.push(kelompokId);
  }
  if (fakultasId) {
    conditions.push('f.id = ?');
    params.push(fakultasId);
  }
  if (statusKelulusan) {
    conditions.push('pp.status_kelulusan = ?');
    params.push(statusKelulusan);
  }
  if (search) {
    conditions.push('(mp.nim LIKE ? OR mp.nama_lengkap LIKE ? OR k.nama_kelompok LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const [rows] = await pool.query(
    `SELECT
       pp.id AS pendaftaran_id,
       pp.status_kelulusan,
       pp.nilai_mentor,
       mp.id AS peserta_id,
       mp.nim,
       mp.nama_lengkap,
       mp.jenis_kelamin,
       mp.angkatan,
       mp.no_hp AS peserta_hp,
       u_p.id AS peserta_user_id,
       u_p.email AS peserta_email,
       f.kode_fakultas,
       f.nama_fakultas,
       ps.nama_prodi,
       k.id AS kelompok_id,
       k.nama_kelompok,
       k.kategori_gender,
       m.nama_lengkap AS mentor_nama,
       (
         SELECT COUNT(*)
         FROM jadwal_pertemuan jp
         WHERE jp.kelompok_id = k.id
           AND jp.status_pertemuan != 'dibatalkan'
       ) AS total_pertemuan,
       (
         SELECT COUNT(*)
         FROM absensi a
         JOIN jadwal_pertemuan jp2 ON a.jadwal_id = jp2.id
         WHERE a.pendaftaran_id = pp.id
           AND jp2.kelompok_id = k.id
           AND a.status_kehadiran = 'hadir'
       ) AS total_hadir,
       (
         SELECT COUNT(*)
         FROM absensi a
         JOIN jadwal_pertemuan jp2 ON a.jadwal_id = jp2.id
         WHERE a.pendaftaran_id = pp.id
           AND jp2.kelompok_id = k.id
           AND a.status_kehadiran = 'izin'
       ) AS total_izin,
       (
         SELECT COUNT(*)
         FROM absensi a
         JOIN jadwal_pertemuan jp2 ON a.jadwal_id = jp2.id
         WHERE a.pendaftaran_id = pp.id
           AND jp2.kelompok_id = k.id
           AND a.status_kehadiran = 'sakit'
       ) AS total_sakit,
       (
         SELECT COUNT(*)
         FROM absensi a
         JOIN jadwal_pertemuan jp2 ON a.jadwal_id = jp2.id
         WHERE a.pendaftaran_id = pp.id
           AND jp2.kelompok_id = k.id
           AND a.status_kehadiran = 'alpa'
       ) AS total_alpa
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN users u_p ON mp.user_id = u_p.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     JOIN fakultas f ON ps.fakultas_id = f.id
     LEFT JOIN anggota_kelompok ak ON ak.pendaftaran_id = pp.id AND ak.status_keanggotaan = 'aktif'
     LEFT JOIN kelompok k ON ak.kelompok_id = k.id
     LEFT JOIN mentor m ON k.mentor_id = m.id
     LEFT JOIN users u_m ON m.user_id = u_m.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = pp.periode_id
     LEFT JOIN dosen d ON dmp.dosen_id = d.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY k.nama_kelompok ASC, mp.nama_lengkap ASC`,
    params
  );

  return rows.map((r) => {
    const totalPertemuan = Number(r.total_pertemuan) || 0;
    const totalHadir = Number(r.total_hadir) || 0;
    const totalIzin = Number(r.total_izin) || 0;
    const totalSakit = Number(r.total_sakit) || 0;
    const totalAlpa = Number(r.total_alpa) || 0;
    const persentaseHadir = totalPertemuan > 0
      ? Number(((totalHadir / totalPertemuan) * 100).toFixed(1))
      : 0;

    return {
      ...r,
      total_pertemuan: totalPertemuan,
      total_hadir: totalHadir,
      total_izin: totalIzin,
      total_sakit: totalSakit,
      total_alpa: totalAlpa,
      persentase_hadir: persentaseHadir
    };
  });
}

async function getKelompokRekapList({
  periodeId,
  fakultasIdFilter = null,
  pembinaUserIdFilter = null,
  mentorIdFilter = null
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

  const [rows] = await pool.query(
    `SELECT
       k.id,
       k.nama_kelompok,
       k.kategori_gender,
       k.kapasitas,
       f.kode_fakultas,
       m.nim AS mentor_nim,
       m.nama_lengkap AS mentor_nama,
       (SELECT COUNT(*) FROM anggota_kelompok ak WHERE ak.kelompok_id = k.id AND ak.status_keanggotaan = 'aktif') AS jumlah_anggota,
       (SELECT COUNT(*) FROM jadwal_pertemuan jp WHERE jp.kelompok_id = k.id AND jp.status_pertemuan != 'dibatalkan') AS total_jadwal,
       (SELECT COUNT(*) FROM jadwal_pertemuan jp WHERE jp.kelompok_id = k.id AND jp.status_pertemuan = 'terlaksana') AS total_terlaksana,
       (SELECT COUNT(*) FROM laporan_kegiatan lk JOIN jadwal_pertemuan jp ON lk.jadwal_id = jp.id WHERE jp.kelompok_id = k.id) AS total_laporan,
       (SELECT COUNT(*) FROM laporan_kegiatan lk JOIN jadwal_pertemuan jp ON lk.jadwal_id = jp.id WHERE jp.kelompok_id = k.id AND lk.status_validasi = 'disetujui') AS laporan_disetujui,
       (SELECT COUNT(*) FROM laporan_kegiatan lk JOIN jadwal_pertemuan jp ON lk.jadwal_id = jp.id WHERE jp.kelompok_id = k.id AND lk.is_terlambat = 1) AS laporan_terlambat,
       (SELECT COUNT(*) FROM absensi a JOIN jadwal_pertemuan jp ON a.jadwal_id = jp.id WHERE jp.kelompok_id = k.id AND a.status_kehadiran = 'hadir') AS total_hadir_kelompok
     FROM kelompok k
     JOIN mentor m ON k.mentor_id = m.id
     JOIN users u_m ON m.user_id = u_m.id
     JOIN program_studi ps_m ON m.prodi_id = ps_m.id
     LEFT JOIN program_studi ps_k ON k.prodi_id = ps_k.id
     LEFT JOIN fakultas f ON COALESCE(ps_k.fakultas_id, ps_m.fakultas_id) = f.id
     LEFT JOIN dosen_mentor_pj dmp ON dmp.mentor_id = m.id AND dmp.periode_id = k.periode_id
     LEFT JOIN dosen d ON dmp.dosen_id = d.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY f.kode_fakultas ASC, k.kategori_gender ASC, k.nama_kelompok ASC`,
    params
  );

  return rows.map((k) => {
    const anggota = Number(k.jumlah_anggota) || 0;
    const terlaksana = Number(k.total_terlaksana) || 0;
    const hadir = Number(k.total_hadir_kelompok) || 0;
    const maxSlot = anggota * terlaksana;
    const rataKehadiran = maxSlot > 0 ? Number(((hadir / maxSlot) * 100).toFixed(1)) : 0;

    return {
      ...k,
      jumlah_anggota: anggota,
      total_jadwal: Number(k.total_jadwal) || 0,
      total_terlaksana: terlaksana,
      total_laporan: Number(k.total_laporan) || 0,
      laporan_disetujui: Number(k.laporan_disetujui) || 0,
      laporan_terlambat: Number(k.laporan_terlambat) || 0,
      rata_kehadiran: rataKehadiran
    };
  });
}

async function updateSingleKelulusan({ pendaftaranId, periodeId, statusKelulusan, fakultasIdFilter = null }) {
  const [[target]] = await pool.query(
    `SELECT pp.id, mp.nim, mp.nama_lengkap, mp.no_hp, ps.fakultas_id, u.id AS user_id, u.email
     FROM pendaftaran_periode pp
     JOIN mahasiswa_peserta mp ON pp.peserta_id = mp.id
     JOIN users u ON mp.user_id = u.id
     JOIN program_studi ps ON mp.prodi_id = ps.id
     WHERE pp.id = ? AND pp.periode_id = ? LIMIT 1`,
    [pendaftaranId, periodeId]
  );

  if (!target) {
    return { updated: false, message: 'Data pendaftaran peserta tidak ditemukan pada periode aktif.' };
  }

  if (fakultasIdFilter && Number(target.fakultas_id) !== Number(fakultasIdFilter)) {
    return { updated: false, message: 'Akses ditolak: Peserta tersebut berada di luar fakultas Anda.' };
  }

  await pool.query(
    'UPDATE pendaftaran_periode SET status_kelulusan = ? WHERE id = ?',
    [statusKelulusan, target.id]
  );

  return { updated: true, peserta: target };
}

async function batchAutoEvaluateKelulusan({ periodeId, minPersentase, fakultasIdFilter = null }) {
  return withTransaction(async (conn) => {
    const pesertaRows = await getPesertaRekapList({ periodeId, fakultasIdFilter });
    let countLulus = 0;
    let countTidakLulus = 0;
    const changedParticipants = [];

    for (const p of pesertaRows) {
      const isLulus = p.total_pertemuan > 0 && p.persentase_hadir >= minPersentase;
      const newStatus = isLulus ? 'lulus' : 'tidak_lulus';

      await conn.query(
        'UPDATE pendaftaran_periode SET status_kelulusan = ? WHERE id = ?',
        [newStatus, p.pendaftaran_id]
      );

      if (p.status_kelulusan !== newStatus) {
        changedParticipants.push({
          userId: p.peserta_user_id,
          email: p.peserta_email,
          no_hp: p.peserta_hp,
          nama_lengkap: p.nama_lengkap,
          newStatus,
          persentaseHadir: p.persentase_hadir
        });
      }

      if (isLulus) countLulus += 1;
      else countTidakLulus += 1;
    }

    return { countLulus, countTidakLulus, totalEvaluated: pesertaRows.length, changedParticipants };
  });
}

module.exports = {
  getFilterOptions,
  getPesertaRekapList,
  getKelompokRekapList,
  updateSingleKelulusan,
  batchAutoEvaluateKelulusan
};