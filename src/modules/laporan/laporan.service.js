const laporanRepository = require('./laporan.repository');
const pertemuanRepository = require('../pertemuan/pertemuan.repository');
const dosenRepository = require('../dosen/dosen.repository');
const akademikService = require('../akademik/akademik.service');
const notifService = require('../notifikasi/notif.service');
const { buildAccessScope } = require('../../core/middlewares/rbac');

async function resolveLaporanRoleScope(user, permissionsSet) {
  const scope = buildAccessScope(user);
  const isUnivAdmin = scope.isUnivAdmin;
  const isFakultasAdmin = !isUnivAdmin && scope.isFakultasAdmin;
  const isPembina = !isUnivAdmin && !isFakultasAdmin && (user.kode_role === 'pembina' || user.kode_role === 'dosen');

  if (isUnivAdmin) {
    return {
      isValidator: permissionsSet.has('laporan.validate'),
      fakultasIdFilter: null,
      dosenIdFilter: null,
      mentorIdFilter: null
    };
  }
  if (isFakultasAdmin) {
    return {
      isValidator: permissionsSet.has('laporan.validate'),
      fakultasIdFilter: scope.fakultasId || -1,
      dosenIdFilter: null,
      mentorIdFilter: null
    };
  }
  if (isPembina) {
    const dosenRow = await dosenRepository.findDosenByUserId(user.id);
    return {
      isValidator: permissionsSet.has('laporan.validate'),
      fakultasIdFilter: null,
      dosenIdFilter: dosenRow ? dosenRow.id : -1,
      mentorIdFilter: null
    };
  }

  return {
    isValidator: false,
    fakultasIdFilter: null,
    dosenIdFilter: null,
    mentorIdFilter: user.mentor_id || -1
  };
}

async function getLaporanIndexData(user, permissionsSet, query) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const roleCtx = await resolveLaporanRoleScope(user, permissionsSet);

  if (!activePeriode) {
    return {
      activePeriode: null,
      isValidator: roleCtx.isValidator,
      laporanList: [],
      unreportedList: [],
      stats: { total: 0, menunggu: 0, disetujui: 0, revisi: 0 },
      filters: { status_validasi: '', search: '' },
      preselectedJadwalId: String(query.jadwal_id || '')
    };
  }

  const filters = {
    status_validasi: String(query.status_validasi || '').trim(),
    search: String(query.search || '').trim()
  };

  const [laporanList, unreportedList] = await Promise.all([
    laporanRepository.findLaporanList({
      periodeId: activePeriode.id,
      mentorIdFilter: roleCtx.mentorIdFilter,
      fakultasIdFilter: roleCtx.fakultasIdFilter,
      dosenIdFilter: roleCtx.dosenIdFilter,
      statusValidasi: filters.status_validasi,
      search: filters.search
    }),
    laporanRepository.getUnreportedPertemuan({
      periodeId: activePeriode.id,
      mentorIdFilter: roleCtx.mentorIdFilter,
      fakultasIdFilter: roleCtx.fakultasIdFilter,
      dosenIdFilter: roleCtx.dosenIdFilter
    })
  ]);

  const stats = {
    total: laporanList.length,
    menunggu: laporanList.filter((l) => l.status_validasi === 'menunggu').length,
    disetujui: laporanList.filter((l) => l.status_validasi === 'disetujui').length,
    revisi: laporanList.filter((l) => l.status_validasi === 'revisi').length
  };

  return {
    activePeriode,
    isValidator: roleCtx.isValidator,
    laporanList,
    unreportedList,
    stats,
    filters,
    preselectedJadwalId: String(query.jadwal_id || '')
  };
}

async function submitLaporan(user, permissionsSet, payload) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const jadwalId = parseInt(payload.jadwal_id, 10);
  const ringkasanMateri = String(payload.ringkasan_materi || '').trim();
  const kendala = String(payload.kendala || '').trim();

  if (!jadwalId || ringkasanMateri.length < 10) {
    return { success: false, message: 'Pilih sesi pertemuan dan isi ringkasan materi minimal 10 karakter.' };
  }

  const detailPertemuan = await pertemuanRepository.findPertemuanDetailById(jadwalId);
  if (!detailPertemuan) {
    return { success: false, message: 'Jadwal pertemuan tidak ditemukan.' };
  }

  const scope = buildAccessScope(user);
  const isUnivAdmin = scope.isUnivAdmin;
  const isInFacultyAdmin = scope.isFakultasAdmin && Number(detailPertemuan.pertemuan.mentor_fakultas_id) === Number(scope.fakultasId);
  const isOwnerMentor = user.mentor_id && Number(detailPertemuan.pertemuan.mentor_id) === Number(user.mentor_id);

  if (!isUnivAdmin && !isInFacultyAdmin && !isOwnerMentor) {
    return { success: false, message: 'Anda tidak berwenang mengunggah laporan untuk pertemuan kelompok lain.' };
  }

  const batasHari = activePeriode ? Number(activePeriode.batas_hari_laporan || 3) : 3;
  const tglPertemuan = new Date(detailPertemuan.pertemuan.tanggal);
  const selisihHari = Math.floor((Date.now() - tglPertemuan.getTime()) / (1000 * 60 * 60 * 24));
  const isTerlambat = selisihHari > batasHari ? 1 : 0;

  const laporanId = await laporanRepository.upsertLaporanKegiatan({
    jadwalId,
    mentorId: detailPertemuan.pertemuan.mentor_id,
    ringkasanMateri,
    kendala,
    isTerlambat
  });

  const recipients = await laporanRepository.getLaporanNotificationRecipients(jadwalId);
  if (recipients.length > 0) {
    await notifService.notifyUsers(recipients, {
      judul: `Laporan Kegiatan Baru (${detailPertemuan.pertemuan.nama_kelompok})`,
      pesan: `Asisten ${detailPertemuan.pertemuan.mentor_nama} mengirim laporan Pertemuan Ke-${detailPertemuan.pertemuan.pertemuan_ke}.`,
      tipe: 'laporan',
      tautanUrl: `/laporan/${laporanId}`,
      sendWhatsApp: true
    });
  }

  return {
    success: true,
    laporanId,
    namaKelompok: detailPertemuan.pertemuan.nama_kelompok,
    pertemuanKe: detailPertemuan.pertemuan.pertemuan_ke,
    isTerlambat
  };
}

async function getLaporanDetailData(laporanId, user, permissionsSet) {
  const laporan = await laporanRepository.findLaporanDetailById(laporanId);
  if (!laporan) {
    return { status: 404, message: 'Laporan kegiatan tidak ditemukan.' };
  }

  const roleCtx = await resolveLaporanRoleScope(user, permissionsSet);
  const scope = buildAccessScope(user);

  let hasAccess = false;
  if (scope.isUnivAdmin) {
    hasAccess = true;
  } else if (scope.isFakultasAdmin) {
    hasAccess = Number(laporan.fakultas_id) === Number(scope.fakultasId);
  } else if (roleCtx.dosenIdFilter) {
    hasAccess = Number(laporan.pembina_dosen_id) === Number(roleCtx.dosenIdFilter);
  } else if (user.mentor_id) {
    hasAccess = Number(laporan.mentor_id) === Number(user.mentor_id);
  }

  if (!hasAccess) {
    return { status: 403, message: 'Anda tidak memiliki akses ke laporan kegiatan ini.' };
  }

  const isOwnerMentor = user.mentor_id && Number(laporan.mentor_id) === Number(user.mentor_id);

  return {
    status: 200,
    laporan,
    isValidator: roleCtx.isValidator,
    isOwnerMentor
  };
}

async function processValidation(laporanId, payload, user, permissionsSet) {
  const statusValidasi = String(payload.status_validasi || '').trim();
  const catatanPengurus = String(payload.catatan_pengurus || '').trim();

  if (!['disetujui', 'revisi'].includes(statusValidasi)) {
    return { success: false, message: 'Status validasi tidak valid.' };
  }
  if (statusValidasi === 'revisi' && catatanPengurus.length < 5) {
    return { success: false, message: 'Harap tuliskan catatan perbaikan minimal 5 karakter saat meminta revisi.' };
  }

  const access = await getLaporanDetailData(laporanId, user, permissionsSet);
  if (access.status !== 200 || !access.isValidator) {
    return { success: false, message: 'Anda tidak memiliki wewenang memvalidasi laporan kegiatan ini.' };
  }

  const laporan = access.laporan;

  await laporanRepository.validateLaporanById({
    laporanId: laporan.id,
    statusValidasi,
    catatanPengurus
  });

  const judul = statusValidasi === 'disetujui'
    ? `Laporan Pertemuan Ke-${laporan.pertemuan_ke} Disetujui`
    : `Laporan Pertemuan Ke-${laporan.pertemuan_ke} Perlu Revisi`;
  const pesan = statusValidasi === 'disetujui'
    ? `Laporan kegiatan kelompok ${laporan.nama_kelompok} telah DISETUJUI.`
    : `Terdapat catatan revisi untuk laporan kelompok ${laporan.nama_kelompok}: "${catatanPengurus}".`;

  await notifService.notifyUsers(
    [{ userId: laporan.mentor_user_id, email: laporan.mentor_email, no_hp: laporan.mentor_hp }],
    {
      judul,
      pesan,
      tipe: 'laporan',
      tautanUrl: `/laporan/${laporan.id}`,
      sendEmail: true,
      sendWhatsApp: true
    }
  );

  return {
    success: true,
    laporan,
    statusValidasi
  };
}

module.exports = {
  getLaporanIndexData,
  submitLaporan,
  getLaporanDetailData,
  processValidation
};