const pertemuanRepository = require('./pertemuan.repository');
const akademikService = require('../akademik/akademik.service');
const dosenRepository = require('../dosen/dosen.repository');
const notifService = require('../notifikasi/notif.service');
const { buildAccessScope } = require('../../core/middlewares/rbac');

async function resolveRoleFilters(user, permissionsSet) {
  const scope = buildAccessScope(user);
  const isUnivAdmin = scope.isUnivAdmin || permissionsSet.has('kelompok.auto_group') || permissionsSet.has('kelompok.override');
  const isFakultasAdmin = !isUnivAdmin && scope.isFakultasAdmin;
  const isManager = isUnivAdmin || isFakultasAdmin;
  const isPembina = !isManager && (user.kode_role === 'pembina' || user.kode_role === 'dosen');

  if (isUnivAdmin) {
    return { isManager: true, isFakultasAdmin: false, valid: true };
  }
  if (isFakultasAdmin) {
    return {
      isManager: true,
      isFakultasAdmin: true,
      fakultasIdFilter: scope.fakultasId || -1,
      valid: true
    };
  }
  if (isPembina) {
    const dosenRow = await dosenRepository.findDosenByUserId(user.id);
    return {
      isManager: false,
      isFakultasAdmin: false,
      dosenIdFilter: dosenRow ? dosenRow.id : -1,
      valid: Boolean(dosenRow)
    };
  }
  if (user.mentor_id) {
    return {
      isManager: false,
      isFakultasAdmin: false,
      mentorIdFilter: user.mentor_id,
      valid: true
    };
  }
  if (user.peserta_id) {
    return {
      isManager: false,
      isFakultasAdmin: false,
      pesertaIdFilter: user.peserta_id,
      valid: true
    };
  }

  return { isManager: false, isFakultasAdmin: false, valid: false };
}

async function getPertemuanIndexData(user, permissionsSet, query) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const roleCtx = await resolveRoleFilters(user, permissionsSet);

  if (!activePeriode || !roleCtx.valid) {
    return {
      activePeriode: activePeriode || null,
      isManager: roleCtx.isManager,
      isFakultasAdmin: roleCtx.isFakultasAdmin,
      groups: [],
      pertemuanList: [],
      stats: { total: 0, terjadwal: 0, terlaksana: 0, dibatalkan: 0 },
      filters: { kelompok_id: '', status_pertemuan: '' }
    };
  }

  const filters = {
    kelompok_id: String(query.kelompok_id || '').trim(),
    status_pertemuan: String(query.status_pertemuan || '').trim()
  };

  const [groups, pertemuanList] = await Promise.all([
    pertemuanRepository.getAccessibleGroups({
      periodeId: activePeriode.id,
      mentorIdFilter: roleCtx.mentorIdFilter || null,
      pesertaIdFilter: roleCtx.pesertaIdFilter || null,
      fakultasIdFilter: roleCtx.fakultasIdFilter || null,
      dosenIdFilter: roleCtx.dosenIdFilter || null
    }),
    pertemuanRepository.findPertemuanList({
      periodeId: activePeriode.id,
      mentorIdFilter: roleCtx.mentorIdFilter || null,
      pesertaIdFilter: roleCtx.pesertaIdFilter || null,
      fakultasIdFilter: roleCtx.fakultasIdFilter || null,
      dosenIdFilter: roleCtx.dosenIdFilter || null,
      kelompokId: filters.kelompok_id,
      statusPertemuan: filters.status_pertemuan
    })
  ]);

  const stats = {
    total: pertemuanList.length,
    terjadwal: pertemuanList.filter((p) => p.status_pertemuan === 'terjadwal').length,
    terlaksana: pertemuanList.filter((p) => p.status_pertemuan === 'terlaksana').length,
    dibatalkan: pertemuanList.filter((p) => p.status_pertemuan === 'dibatalkan').length
  };

  return {
    activePeriode,
    isManager: roleCtx.isManager,
    isFakultasAdmin: roleCtx.isFakultasAdmin,
    groups,
    pertemuanList,
    stats,
    filters
  };
}

async function scheduleNewPertemuan(user, permissionsSet, payload) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Tidak ada periode akademik aktif.' };
  }

  const kelompokId = parseInt(payload.kelompok_id, 10);
  const pertemuanKe = parseInt(payload.pertemuan_ke, 10);
  const topikMateri = String(payload.topik_materi || '').trim();
  const tanggal = String(payload.tanggal || '').trim();
  const waktuMulai = String(payload.waktu_mulai || '').trim();
  const waktuSelesai = String(payload.waktu_selesai || '').trim();
  const lokasi = String(payload.lokasi || '').trim();
  const metode = payload.metode === 'daring' ? 'daring' : 'luring';

  if (!kelompokId || !pertemuanKe || pertemuanKe < 1) {
    return { success: false, message: 'Kelompok dan urutan pertemuan wajib diisi dengan benar.' };
  }
  if (topikMateri.length < 3 || !tanggal || !waktuMulai || !waktuSelesai || !lokasi) {
    return { success: false, message: 'Topik materi, tanggal, waktu mulai/selesai, dan lokasi pertemuan wajib diisi.' };
  }

  const roleCtx = await resolveRoleFilters(user, permissionsSet);
  if (!roleCtx.valid || (!roleCtx.isManager && !roleCtx.mentorIdFilter)) {
    return { success: false, message: 'Anda tidak memiliki wewenang menjadwalkan pertemuan.' };
  }

  const accessibleGroups = await pertemuanRepository.getAccessibleGroups({
    periodeId: activePeriode.id,
    mentorIdFilter: roleCtx.mentorIdFilter || null,
    fakultasIdFilter: roleCtx.fakultasIdFilter || null
  });

  const targetGroup = accessibleGroups.find((g) => Number(g.id) === kelompokId);
  if (!targetGroup) {
    return { success: false, message: 'Anda tidak memiliki wewenang menjadwalkan pertemuan untuk kelompok tersebut.' };
  }

  try {
    const { pertemuanId, memberUsers } = await pertemuanRepository.createPertemuan({
      kelompokId,
      pertemuanKe,
      topikMateri,
      tanggal,
      waktuMulai,
      waktuSelesai,
      lokasi,
      metode
    });

    if (memberUsers.length > 0) {
      await notifService.notifyUsers(memberUsers, {
        judul: `Jadwal Pertemuan Ke-${pertemuanKe} (${targetGroup.nama_kelompok})`,
        pesan: `Materi: "${topikMateri}" (${metode.toUpperCase()}) pada ${tanggal} pukul ${waktuMulai} di ${lokasi}.`,
        tipe: 'jadwal',
        tautanUrl: `/pertemuan/${pertemuanId}`,
        sendWhatsApp: true
      });
    }

    return {
      success: true,
      pertemuanId,
      namaKelompok: targetGroup.nama_kelompok,
      pertemuanKe,
      topikMateri
    };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return { success: false, message: `Pertemuan ke-${pertemuanKe} untuk kelompok ini sudah terjadwal.` };
    }
    throw err;
  }
}

async function getPertemuanDetailData(jadwalId, user, permissionsSet) {
  const detail = await pertemuanRepository.findPertemuanDetailById(jadwalId);
  if (!detail) {
    return { status: 404, message: 'Jadwal pertemuan tidak ditemukan.' };
  }

  const scope = buildAccessScope(user);
  const isUnivAdmin = scope.isUnivAdmin || permissionsSet.has('kelompok.auto_group') || permissionsSet.has('kelompok.override');
  const isFakultasAdmin = !isUnivAdmin && scope.isFakultasAdmin;

  const isInFacultyScope = isFakultasAdmin && (
    Number(detail.pertemuan.mentor_fakultas_id) === Number(scope.fakultasId) ||
    detail.daftarAbsensi.some((a) => Number(a.fakultas_id) === Number(scope.fakultasId))
  );

  const isManager = isUnivAdmin || isInFacultyScope;
  const isOwnerMentor = user.mentor_id && Number(detail.pertemuan.mentor_id) === Number(user.mentor_id);
  const isGroupMember = user.peserta_id && detail.daftarAbsensi.some((a) => Number(a.peserta_id) === Number(user.peserta_id));

  let isAssignedPembina = false;
  if (!isManager && !isOwnerMentor && !isGroupMember && (user.kode_role === 'pembina' || user.kode_role === 'dosen')) {
    const dosenRow = await dosenRepository.findDosenByUserId(user.id);
    if (dosenRow && Number(detail.pertemuan.pembina_dosen_id) === Number(dosenRow.id)) {
      isAssignedPembina = true;
    }
  }

  if (!isManager && !isOwnerMentor && !isGroupMember && !isAssignedPembina) {
    return { status: 403, message: 'Anda tidak memiliki akses ke jadwal pertemuan ini.' };
  }

  const canInputAbsensi = permissionsSet.has('absensi.manage') && (isManager || isOwnerMentor);
  const canManagePertemuan = permissionsSet.has('pertemuan.manage') && (isManager || isOwnerMentor);

  const stats = {
    total: detail.daftarAbsensi.length,
    hadir: detail.daftarAbsensi.filter((a) => a.status_kehadiran === 'hadir').length,
    izin: detail.daftarAbsensi.filter((a) => a.status_kehadiran === 'izin').length,
    sakit: detail.daftarAbsensi.filter((a) => a.status_kehadiran === 'sakit').length,
    alpa: detail.daftarAbsensi.filter((a) => a.status_kehadiran === 'alpa').length
  };

  return {
    status: 200,
    pertemuan: detail.pertemuan,
    daftarAbsensi: detail.daftarAbsensi,
    stats,
    canInputAbsensi,
    canManagePertemuan,
    isOwnerMentor,
    isManager
  };
}

async function changePertemuanStatus(jadwalId, statusBaru, user, permissionsSet) {
  if (!['terjadwal', 'terlaksana', 'dibatalkan'].includes(statusBaru)) {
    return { success: false, message: 'Status pertemuan tidak valid.' };
  }

  const access = await getPertemuanDetailData(jadwalId, user, permissionsSet);
  if (access.status !== 200 || !access.canManagePertemuan) {
    return { success: false, message: 'Anda tidak berhak mengubah status pertemuan ini.' };
  }

  await pertemuanRepository.updatePertemuanStatus(jadwalId, statusBaru);
  return { success: true, statusBaru };
}

async function recordAjaxAttendance(jadwalId, body, user, permissionsSet) {
  const access = await getPertemuanDetailData(jadwalId, user, permissionsSet);
  if (access.status !== 200 || !access.canInputAbsensi) {
    return { status: 403, success: false, message: 'Akses pencatatan absensi ditolak.' };
  }

  if (body.mark_all_hadir === true) {
    const stats = await pertemuanRepository.markAllHadirTransaction({
      jadwalId: Number(jadwalId)
    });
    return { status: 200, success: true, stats };
  }

  const pendaftaranId = parseInt(body.pendaftaran_id, 10);
  const statusKehadiran = String(body.status_kehadiran || '').trim().toLowerCase();
  const catatan = String(body.catatan || '').trim().slice(0, 255);

  if (!pendaftaranId || !['hadir', 'izin', 'sakit', 'alpa'].includes(statusKehadiran)) {
    return { status: 400, success: false, message: 'Data absensi tidak valid.' };
  }

  try {
    const stats = await pertemuanRepository.upsertSingleAbsensi({
      jadwalId: Number(jadwalId),
      pendaftaranId,
      statusKehadiran,
      catatan
    });
    return { status: 200, success: true, stats };
  } catch (err) {
    if (err.isBusinessError) {
      return { status: 400, success: false, message: err.message };
    }
    throw err;
  }
}

module.exports = {
  getPertemuanIndexData,
  scheduleNewPertemuan,
  getPertemuanDetailData,
  changePertemuanStatus,
  recordAjaxAttendance
};