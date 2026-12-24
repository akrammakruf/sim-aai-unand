const rekapRepository = require('./rekapitulasi.repository');
const akademikService = require('../akademik/akademik.service');
const notifService = require('../notifikasi/notif.service');
const { buildSafeCsv } = require('../../core/utils/csvSanitizer');
const { buildAccessScope } = require('../../core/middlewares/rbac');

function resolveRoleScope(user, permissionsSet) {
  const scope = buildAccessScope(user);
  const canManageKelulusan =
    permissionsSet.has('rekapitulasi.manage') ||
    scope.isUnivAdmin ||
    scope.isFakultasAdmin;

  if (scope.isUnivAdmin) {
    return {
      isManager: true,
      canManageKelulusan,
      fakultasIdFilter: null,
      pembinaUserIdFilter: null,
      mentorIdFilter: null,
      pesertaIdFilter: null
    };
  }
  if (scope.isFakultasAdmin) {
    return {
      isManager: true,
      canManageKelulusan,
      fakultasIdFilter: scope.fakultasId || -1,
      pembinaUserIdFilter: null,
      mentorIdFilter: null,
      pesertaIdFilter: null
    };
  }
  if (scope.isPembina) {
    return {
      isManager: true,
      canManageKelulusan: false,
      fakultasIdFilter: null,
      pembinaUserIdFilter: scope.pembinaUserId,
      mentorIdFilter: null,
      pesertaIdFilter: null
    };
  }
  if (user.mentor_id) {
    return {
      isManager: false,
      canManageKelulusan: false,
      fakultasIdFilter: null,
      pembinaUserIdFilter: null,
      mentorIdFilter: user.mentor_id,
      pesertaIdFilter: null
    };
  }
  if (user.peserta_id) {
    return {
      isManager: false,
      canManageKelulusan: false,
      fakultasIdFilter: null,
      pembinaUserIdFilter: null,
      mentorIdFilter: null,
      pesertaIdFilter: user.peserta_id
    };
  }
  return {
    isManager: false,
    canManageKelulusan: false,
    fakultasIdFilter: null,
    pembinaUserIdFilter: null,
    mentorIdFilter: -1,
    pesertaIdFilter: -1
  };
}

async function getRekapitulasiIndexData(user, permissionsSet, query) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const scope = resolveRoleScope(user, permissionsSet);

  const filters = {
    tab: query.tab === 'kelompok' ? 'kelompok' : 'peserta',
    kelompok_id: String(query.kelompok_id || '').trim(),
    fakultas_id: String(query.fakultas_id || '').trim(),
    status_kelulusan: String(query.status_kelulusan || '').trim(),
    search: String(query.search || '').trim()
  };

  if (!activePeriode) {
    return {
      activePeriode: null,
      scope,
      canManageKelulusan: scope.canManageKelulusan,
      filters,
      filterOptions: { kelompokList: [], fakultasList: [] },
      pesertaList: [],
      kelompokList: [],
      summary: {
        totalPeserta: 0,
        rataKehadiran: 0,
        lulus: 0,
        berjalan: 0,
        tidakLulus: 0,
        laporanDisetujui: 0
      }
    };
  }

  const [filterOptions, pesertaList, kelompokList] = await Promise.all([
    rekapRepository.getFilterOptions({
      periodeId: activePeriode.id,
      fakultasIdFilter: scope.fakultasIdFilter,
      pembinaUserIdFilter: scope.pembinaUserIdFilter,
      mentorIdFilter: scope.mentorIdFilter
    }),
    rekapRepository.getPesertaRekapList({
      periodeId: activePeriode.id,
      fakultasIdFilter: scope.fakultasIdFilter,
      pembinaUserIdFilter: scope.pembinaUserIdFilter,
      mentorIdFilter: scope.mentorIdFilter,
      pesertaIdFilter: scope.pesertaIdFilter,
      kelompokId: filters.kelompok_id,
      fakultasId: filters.fakultas_id,
      statusKelulusan: filters.status_kelulusan,
      search: filters.search
    }),
    rekapRepository.getKelompokRekapList({
      periodeId: activePeriode.id,
      fakultasIdFilter: scope.fakultasIdFilter,
      pembinaUserIdFilter: scope.pembinaUserIdFilter,
      mentorIdFilter: scope.mentorIdFilter
    })
  ]);

  const totalPeserta = pesertaList.length;
  const sumPersen = pesertaList.reduce((acc, p) => acc + p.persentase_hadir, 0);
  const rataKehadiran = totalPeserta > 0 ? Number((sumPersen / totalPeserta).toFixed(1)) : 0;

  const summary = {
    totalPeserta,
    rataKehadiran,
    lulus: pesertaList.filter((p) => p.status_kelulusan === 'lulus').length,
    berjalan: pesertaList.filter((p) => p.status_kelulusan === 'berjalan').length,
    tidakLulus: pesertaList.filter((p) => p.status_kelulusan === 'tidak_lulus').length,
    laporanDisetujui: kelompokList.reduce((acc, k) => acc + k.laporan_disetujui, 0)
  };

  return {
    activePeriode,
    scope,
    canManageKelulusan: scope.canManageKelulusan,
    filters,
    filterOptions,
    pesertaList,
    kelompokList,
    summary
  };
}

async function generateExportCsv(user, permissionsSet, query) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Tidak ada periode akademik aktif untuk diekspor.' };
  }

  const scope = resolveRoleScope(user, permissionsSet);
  const periodeTag = `${activePeriode.tahun_ajaran.replace(/\//g, '-')}_${activePeriode.semester}`;

  if (query.type === 'kelompok') {
    const kelompokList = await rekapRepository.getKelompokRekapList({
      periodeId: activePeriode.id,
      fakultasIdFilter: scope.fakultasIdFilter,
      pembinaUserIdFilter: scope.pembinaUserIdFilter,
      mentorIdFilter: scope.mentorIdFilter
    });

    const headers = [
      'No',
      'Fakultas',
      'Nama Kelompok',
      'Kategori',
      'NIM Asisten',
      'Nama Asisten',
      'Jumlah Anggota',
      'Pertemuan Terlaksana',
      'Total Jadwal',
      'Laporan Disetujui',
      'Laporan Terlambat',
      'Rata-rata Kehadiran (%)'
    ];

    const rows = kelompokList.map((k, idx) => [
      idx + 1,
      k.kode_fakultas || '-',
      k.nama_kelompok,
      k.kategori_gender,
      k.mentor_nim,
      k.mentor_nama,
      k.jumlah_anggota,
      k.total_terlaksana,
      k.total_jadwal,
      k.laporan_disetujui,
      k.laporan_terlambat,
      `${k.rata_kehadiran}%`
    ]);

    return {
      success: true,
      filename: `Rekap_Kelompok_AAI_${periodeTag}.csv`,
      csvContent: buildSafeCsv(headers, rows),
      recordCount: rows.length
    };
  }

  const pesertaList = await rekapRepository.getPesertaRekapList({
    periodeId: activePeriode.id,
    fakultasIdFilter: scope.fakultasIdFilter,
    pembinaUserIdFilter: scope.pembinaUserIdFilter,
    mentorIdFilter: scope.mentorIdFilter,
    pesertaIdFilter: scope.pesertaIdFilter,
    kelompokId: String(query.kelompok_id || '').trim(),
    fakultasId: String(query.fakultas_id || '').trim(),
    statusKelulusan: String(query.status_kelulusan || '').trim(),
    search: String(query.search || '').trim()
  });

  const headers = [
    'No',
    'NIM',
    'Nama Lengkap',
    'Jenis Kelamin',
    'Fakultas',
    'Program Studi',
    'Angkatan',
    'Kelompok',
    'Asisten',
    'Total Sesi',
    'Hadir',
    'Izin',
    'Sakit',
    'Alpa',
    'Persentase Kehadiran (%)',
    'Nilai Asisten',
    'Status Kelulusan'
  ];

  const rows = pesertaList.map((p, idx) => [
    idx + 1,
    p.nim,
    p.nama_lengkap,
    p.jenis_kelamin === 'L' ? 'Ikhwan (L)' : 'Akhwat (P)',
    p.kode_fakultas,
    p.nama_prodi,
    p.angkatan,
    p.nama_kelompok || 'Belum Ditempatkan',
    p.mentor_nama || '-',
    p.total_pertemuan,
    p.total_hadir,
    p.total_izin,
    p.total_sakit,
    p.total_alpa,
    `${p.persentase_hadir}%`,
    p.nilai_mentor !== null && p.nilai_mentor !== undefined ? p.nilai_mentor : '-',
    p.status_kelulusan.toUpperCase()
  ]);

  return {
    success: true,
    filename: `Rekap_Kehadiran_Peserta_AAI_${periodeTag}.csv`,
    csvContent: buildSafeCsv(headers, rows),
    recordCount: rows.length
  };
}

async function setPesertaKelulusan(pendaftaranId, statusKelulusan, currentUser) {
  if (!['berjalan', 'lulus', 'tidak_lulus'].includes(statusKelulusan)) {
    return { success: false, message: 'Status kelulusan tidak valid.' };
  }

  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Tidak ada periode akademik aktif.' };
  }

  const scope = buildAccessScope(currentUser);
  const fakultasIdFilter = scope.isFakultasAdmin ? (scope.fakultasId || -1) : null;

  const result = await rekapRepository.updateSingleKelulusan({
    pendaftaranId: Number(pendaftaranId),
    periodeId: activePeriode.id,
    statusKelulusan,
    fakultasIdFilter
  });

  if (!result.updated) {
    return { success: false, message: result.message };
  }

  if (['lulus', 'tidak_lulus'].includes(statusKelulusan) && result.peserta) {
    const labelStatus = statusKelulusan === 'lulus' ? 'LULUS' : 'TIDAK LULUS';
    await notifService.notifyUsers(
      [{ userId: result.peserta.user_id, email: result.peserta.email, no_hp: result.peserta.no_hp }],
      {
        judul: `Penetapan Status Kelulusan AAI (${labelStatus})`,
        pesan: `Status kelulusan Asistensi Agama Islam Anda pada periode ${activePeriode.tahun_ajaran} (${activePeriode.semester}) ditetapkan: ${labelStatus}.`,
        tipe: 'kelulusan',
        tautanUrl: '/rekapitulasi',
        sendWhatsApp: true
      }
    );
  }

  return { success: true };
}

async function runAutoKelulusan(minPersentaseInput, currentUser) {
  const minPersentase = Number(minPersentaseInput);
  if (Number.isNaN(minPersentase) || minPersentase < 0 || minPersentase > 100) {
    return { success: false, message: 'Persentase minimal kelulusan harus antara 0 hingga 100.' };
  }

  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Tidak ada periode akademik aktif.' };
  }

  const scope = buildAccessScope(currentUser);
  if (scope.isFakultasAdmin && !scope.fakultasId) {
    return { success: false, message: 'Akun Admin Fakultas Anda belum terikat pada fakultas manapun.' };
  }

  const fakultasIdFilter = scope.isFakultasAdmin ? scope.fakultasId : null;

  const result = await rekapRepository.batchAutoEvaluateKelulusan({
    periodeId: activePeriode.id,
    minPersentase,
    fakultasIdFilter
  });

  for (const p of result.changedParticipants) {
    const labelStatus = p.newStatus === 'lulus' ? 'LULUS' : 'TIDAK LULUS';
    await notifService.notifyUsers(
      [{ userId: p.userId, email: p.email, no_hp: p.no_hp }],
      {
        judul: `Hasil Evaluasi Kelulusan AAI (${labelStatus})`,
        pesan: `Berdasarkan kehadiran ${p.persentaseHadir}% (ambang minimal ${minPersentase}%), status kelulusan AAI Anda ditetapkan: ${labelStatus}.`,
        tipe: 'kelulusan',
        tautanUrl: '/rekapitulasi',
        sendWhatsApp: true
      }
    );
  }

  return {
    success: true,
    minPersentase,
    ...result
  };
}

module.exports = {
  getRekapitulasiIndexData,
  generateExportCsv,
  setPesertaKelulusan,
  runAutoKelulusan
};