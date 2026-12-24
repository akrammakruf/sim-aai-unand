const yaumiRepository = require('./yaumi.repository');
const akademikService = require('../akademik/akademik.service');
const dosenRepository = require('../dosen/dosen.repository');
const notifService = require('../notifikasi/notif.service');
const { buildSafeCsv } = require('../../core/utils/csvSanitizer');
const { buildAccessScope } = require('../../core/middlewares/rbac');

function groupIndikatorByCategory(indikatorList) {
  const grouped = {};
  for (const item of indikatorList) {
    if (!grouped[item.kelompok_amalan]) {
      grouped[item.kelompok_amalan] = [];
    }
    grouped[item.kelompok_amalan].push(item);
  }
  return grouped;
}

async function getYaumiPageData(user, permissionsSet, query) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const scope = buildAccessScope(user);

  const isUnivAdmin = scope.isUnivAdmin || permissionsSet.has('yaumi.manage');
  const isFakultasAdmin = !isUnivAdmin && scope.isFakultasAdmin;
  const isMonitorAdmin = isUnivAdmin || isFakultasAdmin;
  const isPembina = !isMonitorAdmin && (user.kode_role === 'pembina' || user.kode_role === 'dosen');
  const isMentor = !isMonitorAdmin && !isPembina && user.kode_role === 'mentor';
  const isPeserta = !isMonitorAdmin && !isPembina && !isMentor;

  const filters = {
    sesi_id: String(query.sesi_id || '').trim(),
    kelompok_id: String(query.kelompok_id || '').trim(),
    search: String(query.search || '').trim(),
    tab: String(query.tab || '').trim()
  };

  if (!activePeriode) {
    return {
      activePeriode: null,
      isAdmin: isMonitorAdmin,
      canManageSesi: isUnivAdmin,
      isFakultasAdmin,
      isDosen: isPembina,
      isMentor,
      isPeserta,
      filters,
      masterGrouped: {},
      sesiList: [],
      selectedSesi: null,
      sesiIndikatorGrouped: {},
      existingForm: { header: null, detailMap: {} },
      pesertaLogs: [],
      mentorLogs: [],
      kelompokOptions: []
    };
  }

  const [masterList, sesiList] = await Promise.all([
    yaumiRepository.getGroupedMasterAmalan(),
    yaumiRepository.getAllSesiByPeriode(activePeriode.id, !isUnivAdmin)
  ]);

  const masterGrouped = groupIndikatorByCategory(masterList);

  const publishedSesiList = sesiList.filter((s) => s.status_publikasi === 'published');
  const targetSesiId = filters.sesi_id
    ? Number(filters.sesi_id)
    : (publishedSesiList.length > 0 ? publishedSesiList[publishedSesiList.length - 1].id : (sesiList[0]?.id || null));

  const selectedSesi = sesiList.find((s) => Number(s.id) === Number(targetSesiId)) || null;
  const sesiIndikatorList = selectedSesi ? await yaumiRepository.getSesiIndikatorList(selectedSesi.id) : [];
  const sesiIndikatorGrouped = groupIndikatorByCategory(sesiIndikatorList);

  let existingForm = { header: null, detailMap: {} };
  let pesertaLogs = [];
  let mentorLogs = [];
  let kelompokOptions = [];

  if (isMonitorAdmin) {
    const fakultasIdFilter = isFakultasAdmin ? (scope.fakultasId || -1) : null;
    [pesertaLogs, mentorLogs, kelompokOptions] = await Promise.all([
      yaumiRepository.getPesertaLogsMonitoring({
        periodeId: activePeriode.id,
        mentorIdFilter: null,
        dosenIdFilter: null,
        fakultasIdFilter,
        sesiIdFilter: filters.sesi_id,
        kelompokIdFilter: filters.kelompok_id,
        search: filters.search
      }),
      yaumiRepository.getMentorLogsMonitoringForAdmin({
        periodeId: activePeriode.id,
        fakultasIdFilter,
        sesiIdFilter: filters.sesi_id,
        search: filters.search
      }),
      yaumiRepository.getKelompokFilterOptions(activePeriode.id, null, fakultasIdFilter)
    ]);
  } else if (isPembina) {
    const dosenRow = await dosenRepository.findDosenByUserId(user.id);
    const dosenId = dosenRow ? dosenRow.id : -1;

    [pesertaLogs, kelompokOptions] = await Promise.all([
      yaumiRepository.getPesertaLogsMonitoring({
        periodeId: activePeriode.id,
        mentorIdFilter: null,
        dosenIdFilter: dosenId,
        fakultasIdFilter: null,
        sesiIdFilter: filters.sesi_id,
        kelompokIdFilter: filters.kelompok_id,
        search: filters.search
      }),
      yaumiRepository.getKelompokFilterOptions(activePeriode.id, null, null)
    ]);
  } else if (isMentor) {
    const mentorRow = await yaumiRepository.findMentorByUserId(user.id);
    const mentorId = mentorRow ? mentorRow.id : -1;

    if (selectedSesi) {
      existingForm = await yaumiRepository.getExistingSubmission({
        sesiId: selectedSesi.id,
        respondenRole: 'mentor',
        mentorId
      });
    }

    [pesertaLogs, kelompokOptions] = await Promise.all([
      yaumiRepository.getPesertaLogsMonitoring({
        periodeId: activePeriode.id,
        mentorIdFilter: mentorId,
        dosenIdFilter: null,
        fakultasIdFilter: null,
        sesiIdFilter: filters.sesi_id,
        kelompokIdFilter: filters.kelompok_id,
        search: filters.search
      }),
      yaumiRepository.getKelompokFilterOptions(activePeriode.id, mentorId, null)
    ]);
  } else if (isPeserta) {
    const pesertaRow = await yaumiRepository.findActivePendaftaranPeserta(user.id, activePeriode.id);
    if (pesertaRow && selectedSesi) {
      existingForm = await yaumiRepository.getExistingSubmission({
        sesiId: selectedSesi.id,
        respondenRole: 'peserta',
        pendaftaranId: pesertaRow.pendaftaran_id
      });
    }
  }

  return {
    activePeriode,
    isAdmin: isMonitorAdmin,
    canManageSesi: isUnivAdmin,
    isFakultasAdmin,
    isDosen: isPembina,
    isMentor,
    isPeserta,
    filters,
    masterGrouped,
    sesiList,
    selectedSesi,
    sesiIndikatorGrouped,
    existingForm,
    pesertaLogs,
    mentorLogs,
    kelompokOptions
  };
}

async function createSesiDraft(user, body) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) return { success: false, message: 'Tidak ada periode akademik aktif.' };

  const pekanKe = parseInt(body.pekan_ke, 10);
  const judulPekan = String(body.judul_pekan || '').trim();
  const tanggalMulai = String(body.tanggal_mulai || '').trim();
  const tanggalSelesai = String(body.tanggal_selesai || '').trim();
  const targetResponden = ['semua', 'peserta', 'mentor'].includes(body.target_responden)
    ? body.target_responden
    : 'semua';
  const catatanAdmin = String(body.catatan_admin || '').trim();

  const rawAmalan = body.amalan_ids
    ? (Array.isArray(body.amalan_ids) ? body.amalan_ids : [body.amalan_ids])
    : [];
  const amalanIds = rawAmalan.map((id) => parseInt(id, 10)).filter((n) => n > 0);

  if (!pekanKe || !judulPekan || !tanggalMulai || !tanggalSelesai) {
    return { success: false, message: 'Nomor pekan, judul pekan, dan rentang tanggal pengisian wajib diisi.' };
  }
  if (tanggalSelesai < tanggalMulai) {
    return { success: false, message: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' };
  }
  if (amalanIds.length === 0) {
    return { success: false, message: 'Pilih minimal satu indikator Amalan Yaumi untuk pekan ini.' };
  }

  try {
    const sesiId = await yaumiRepository.createDraftSesiYaumi({
      periodeId: activePeriode.id,
      pekanKe,
      judulPekan,
      tanggalMulai,
      tanggalSelesai,
      targetResponden,
      catatanAdmin,
      amalanIds,
      createdBy: user.id
    });
    return { success: true, sesiId, judulPekan };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return { success: false, message: `Pekan ke-${pekanKe} sudah dibuat pada periode aktif ini.` };
    }
    throw err;
  }
}

async function publishSesi(sesiId) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) return { success: false, message: 'Tidak ada periode akademik aktif.' };

  const sesi = await yaumiRepository.publishSesiYaumi(Number(sesiId), activePeriode.id);
  if (!sesi) return { success: false, message: 'Sesi Amalan Yaumi tidak ditemukan.' };

  const recipients = await yaumiRepository.getSesiNotificationRecipients(sesi.target_responden, activePeriode.id);
  if (recipients.length > 0) {
    await notifService.notifyUsers(recipients, {
      judul: `Amalan Yaumi ${sesi.judul_pekan} Dibuka`,
      pesan: `Formulir Amalan Yaumi (${sesi.judul_pekan}) telah dibuka. Silakan isi sebelum ${sesi.tanggal_selesai}.`,
      tipe: 'sistem',
      tautanUrl: '/yaumi',
      sendEmail: false,
      sendWhatsApp: true
    });
  }

  return { success: true, judulPekan: sesi.judul_pekan };
}

async function closeSesi(sesiId) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) return { success: false, message: 'Tidak ada periode aktif.' };
  await yaumiRepository.closeSesiYaumi(Number(sesiId), activePeriode.id);
  return { success: true };
}

async function submitYaumiForm(user, body) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) return { success: false, message: 'Tidak ada periode akademik aktif.' };

  const sesiId = Number(body.sesi_id);
  const sesiList = await yaumiRepository.getAllSesiByPeriode(activePeriode.id, true);
  const sesi = sesiList.find((s) => Number(s.id) === sesiId);

  if (!sesi) return { success: false, message: 'Sesi Amalan Yaumi tidak ditemukan atau belum diterbitkan Admin.' };
  if (sesi.status_publikasi !== 'published') return { success: false, message: 'Sesi pengisian Amalan Yaumi pekan ini sudah ditutup.' };

  const respondenRole = user.kode_role === 'mentor' ? 'mentor' : 'peserta';
  let pendaftaranId = null;
  let mentorId = null;

  if (respondenRole === 'mentor') {
    const m = await yaumiRepository.findMentorByUserId(user.id);
    if (!m) return { success: false, message: 'Profil asisten tidak ditemukan.' };
    mentorId = m.id;
  } else {
    const p = await yaumiRepository.findActivePendaftaranPeserta(user.id, activePeriode.id);
    if (!p || p.status_verifikasi !== 'terverifikasi') {
      return { success: false, message: 'Status kepesertaan Anda belum terverifikasi.' };
    }
    pendaftaranId = p.pendaftaran_id;
  }

  const indikatorList = await yaumiRepository.getSesiIndikatorList(sesiId);
  const nilaiInput = body.nilai || {};

  const parsedItems = indikatorList.map((ind) => ({
    amalanId: ind.id,
    nilaiCapaian: Math.max(0, parseInt(nilaiInput[String(ind.id)], 10) || 0)
  }));

  const topikBahasan = String(body.topik_bahasan || '').trim().slice(0, 255);
  const kesanSaran = String(body.kesan_saran || '').trim();

  await yaumiRepository.upsertWeeklySubmission({
    sesiId,
    respondenRole,
    pendaftaranId,
    mentorId,
    topikBahasan,
    kesanSaran,
    items: parsedItems
  });

  return { success: true, sesiId };
}

async function exportCsvReport(user, permissionsSet, query) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) return { success: false, message: 'Tidak ada periode aktif.' };

  const scope = buildAccessScope(user);
  const isUnivAdmin = scope.isUnivAdmin || permissionsSet.has('yaumi.manage');
  const isFakultasAdmin = !isUnivAdmin && scope.isFakultasAdmin;
  const isMonitorAdmin = isUnivAdmin || isFakultasAdmin;
  const fakultasIdFilter = isFakultasAdmin ? (scope.fakultasId || -1) : null;

  const masterAll = await yaumiRepository.getGroupedMasterAmalan();

  if (isMonitorAdmin && query.responden === 'mentor') {
    const rowsData = await yaumiRepository.getMentorLogsMonitoringForAdmin({
      periodeId: activePeriode.id,
      fakultasIdFilter,
      sesiIdFilter: String(query.sesi_id || '').trim(),
      search: String(query.search || '').trim()
    });

    const headers = [
      'No', 'Pekan', 'NIM Asisten', 'Nama Asisten', 'Gender',
      ...masterAll.map((m) => `${m.nama_amalan} (${m.satuan})`),
      'Topik Bahasan', 'Kesan & Saran'
    ];
    const rows = rowsData.map((r, i) => [
      i + 1, r.judul_pekan, r.nim, r.nama_lengkap, r.jenis_kelamin,
      ...masterAll.map((m) => r.detailFlatMap[m.nama_amalan] ?? 0),
      r.topik_bahasan || '-', r.kesan_saran || '-'
    ]);

    return {
      success: true,
      filename: 'Rekap_Detail_Yaumi_Asisten_AAI.csv',
      csvContent: buildSafeCsv(headers, rows)
    };
  }

  const isPembina = !isMonitorAdmin && (user.kode_role === 'pembina' || user.kode_role === 'dosen');
  const mentorRow = user.kode_role === 'mentor' ? await yaumiRepository.findMentorByUserId(user.id) : null;
  const dosenRow = isPembina ? await dosenRepository.findDosenByUserId(user.id) : null;

  const rowsData = await yaumiRepository.getPesertaLogsMonitoring({
    periodeId: activePeriode.id,
    mentorIdFilter: mentorRow ? mentorRow.id : null,
    dosenIdFilter: dosenRow ? dosenRow.id : null,
    fakultasIdFilter,
    sesiIdFilter: String(query.sesi_id || '').trim(),
    kelompokIdFilter: String(query.kelompok_id || '').trim(),
    search: String(query.search || '').trim()
  });

  const headers = [
    'No', 'Pekan', 'NIM', 'Nama Peserta', 'Fakultas', 'Kelompok', 'Asisten',
    ...masterAll.map((m) => `${m.nama_amalan} (${m.satuan})`),
    'Topik Bahasan', 'Kesan & Saran'
  ];
  const rows = rowsData.map((r, i) => [
    i + 1, r.judul_pekan, r.nim, r.nama_lengkap, r.kode_fakultas,
    r.nama_kelompok || '-', r.mentor_nama || '-',
    ...masterAll.map((m) => r.detailFlatMap[m.nama_amalan] ?? 0),
    r.topik_bahasan || '-', r.kesan_saran || '-'
  ]);

  return {
    success: true,
    filename: 'Rekap_Detail_Yaumi_Peserta_AAI.csv',
    csvContent: buildSafeCsv(headers, rows)
  };
}

module.exports = {
  getYaumiPageData,
  createSesiDraft,
  publishSesi,
  closeSesi,
  submitYaumiForm,
  exportCsvReport
};