const kelompokRepository = require('./kelompok.repository');
const akademikService = require('../akademik/akademik.service');
const notifService = require('../notifikasi/notif.service');
const { buildAccessScope } = require('../../core/middlewares/rbac');

function parseSimpleCsv(rawText) {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const delimiter = lines[0].includes(';') ? ';' : ',';
  const headers = lines[0].split(delimiter).map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
  const records = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] !== undefined ? cols[idx] : '';
    });
    records.push(obj);
  }
  return records;
}

async function getKelompokIndexData(user, permissionsSet, query) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const scope = buildAccessScope(user);
  const isManager = permissionsSet.has('kelompok.auto_group') || permissionsSet.has('kelompok.override');

  if (!activePeriode) {
    return {
      activePeriode: null,
      isManager,
      scope,
      readiness: null,
      kelompokList: [],
      activeMentors: [],
      fakultasLinks: [],
      filters: { kategori_gender: '', search: '' }
    };
  }

  const filters = {
    kategori_gender: String(query.kategori_gender || '').trim(),
    search: String(query.search || '').trim()
  };

  let fakultasIdFilter = null;
  let pembinaUserIdFilter = null;
  let mentorIdFilter = null;
  let pesertaIdFilter = null;

  if (scope.isFakultasAdmin) {
    fakultasIdFilter = scope.fakultasId || -1;
  } else if (scope.isPembina) {
    pembinaUserIdFilter = scope.pembinaUserId;
  } else if (!isManager) {
    if (user.mentor_id) {
      mentorIdFilter = user.mentor_id;
    } else if (user.peserta_id) {
      pesertaIdFilter = user.peserta_id;
    } else {
      return {
        activePeriode,
        isManager: false,
        scope,
        readiness: null,
        kelompokList: [],
        activeMentors: [],
        fakultasLinks: [],
        filters
      };
    }
  }

  const kelompokList = await kelompokRepository.findKelompokList({
    periodeId: activePeriode.id,
    fakultasIdFilter,
    pembinaUserIdFilter,
    mentorIdFilter,
    pesertaIdFilter,
    kategoriGender: filters.kategori_gender,
    search: filters.search
  });

  let readiness = null;
  let activeMentors = [];
  let fakultasLinks = [];

  if (isManager) {
    readiness = await kelompokRepository.getGroupingReadinessStats(activePeriode.id, fakultasIdFilter);
    const [ikhwanMentors, akhwatMentors] = await Promise.all([
      kelompokRepository.getActiveMentorsByGender('L', activePeriode.id, fakultasIdFilter),
      kelompokRepository.getActiveMentorsByGender('P', activePeriode.id, fakultasIdFilter)
    ]);
    activeMentors = [...ikhwanMentors, ...akhwatMentors];
  }

  if (permissionsSet.has('grouping_link.manage') || scope.isUnivAdmin || scope.isFakultasAdmin) {
    fakultasLinks = await kelompokRepository.getFakultasGroupingLinks(
      activePeriode.id,
      scope.isFakultasAdmin ? (scope.fakultasId || -1) : null
    );
  }

  return {
    activePeriode,
    isManager,
    scope,
    readiness,
    kelompokList,
    activeMentors,
    fakultasLinks,
    filters
  };
}

async function getKelompokDetailData(kelompokId, user, permissionsSet) {
  const detail = await kelompokRepository.findKelompokDetailById(kelompokId);
  if (!detail) {
    return { status: 404, message: 'Kelompok asistensi tidak ditemukan.' };
  }

  const scope = buildAccessScope(user);
  const isManager = permissionsSet.has('kelompok.auto_group') || permissionsSet.has('kelompok.override');

  if (scope.isFakultasAdmin) {
    if (!scope.fakultasId || Number(detail.kelompok.fakultas_id) !== Number(scope.fakultasId)) {
      return { status: 403, message: 'Akses ditolak: Kelompok ini berada di luar fakultas Anda.' };
    }
  } else if (scope.isPembina) {
    const uid = Number(scope.pembinaUserId);
    const isUnderPembina =
      Number(detail.kelompok.pembina_id) === uid ||
      Number(detail.kelompok.mentor_pembina_id) === uid ||
      Number(detail.kelompok.mentor_user_pembina_id) === uid ||
      Number(detail.kelompok.dmp_pembina_user_id) === uid;
    if (!isUnderPembina) {
      return { status: 403, message: 'Akses ditolak: Kelompok ini tidak berada di bawah binaan Anda.' };
    }
  } else if (!isManager) {
    const isGroupMentor = user.mentor_id && Number(detail.kelompok.mentor_id) === Number(user.mentor_id);
    const isGroupMember = user.peserta_id && detail.anggota.some((a) => Number(a.peserta_id) === Number(user.peserta_id));

    if (!isGroupMentor && !isGroupMember) {
      return { status: 403, message: 'Anda tidak memiliki akses ke kelompok ini.' };
    }
  }

  let sameGenderGroups = [];
  let eligibleMentors = [];

  if (permissionsSet.has('kelompok.override')) {
    const fScope = scope.isFakultasAdmin ? scope.fakultasId : null;
    sameGenderGroups = await kelompokRepository.findKelompokList({
      periodeId: detail.kelompok.periode_id,
      fakultasIdFilter: fScope,
      kategoriGender: detail.kelompok.kategori_gender
    });
    sameGenderGroups = sameGenderGroups.filter((g) => Number(g.id) !== Number(detail.kelompok.id));

    const genderCode = detail.kelompok.kategori_gender === 'Ikhwan' ? 'L' : 'P';
    eligibleMentors = await kelompokRepository.getActiveMentorsByGender(
      genderCode,
      detail.kelompok.periode_id,
      fScope
    );
  }

  return {
    status: 200,
    isManager,
    kelompok: detail.kelompok,
    anggota: detail.anggota,
    sameGenderGroups,
    eligibleMentors
  };
}

async function runAutoGrouping(targetSizeInput, user) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Tidak ada periode akademik yang aktif.' };
  }

  const scope = buildAccessScope(user);
  if (scope.isFakultasAdmin && !scope.fakultasId) {
    return { success: false, message: 'Akun Admin Fakultas Anda belum terikat pada fakultas manapun.' };
  }

  const targetGroupSize = Math.min(Math.max(parseInt(targetSizeInput, 10) || 12, 4), 25);
  const fakultasId = scope.isFakultasAdmin ? scope.fakultasId : null;

  try {
    const result = await kelompokRepository.executeAutoGroupingTransaction(
      activePeriode.id,
      targetGroupSize,
      fakultasId
    );

    for (const notif of result.notificationsToSend) {
      await notifService.notifyUsers(
        [{ userId: notif.userId, email: notif.email, no_hp: notif.no_hp }],
        {
          judul: notif.judul,
          pesan: notif.pesan,
          tipe: notif.tipe,
          tautanUrl: notif.tautanUrl,
          sendWhatsApp: true
        }
      );
    }

    return {
      success: true,
      totalAssigned: result.totalAssigned,
      totalNewGroups: result.totalNewGroups
    };
  } catch (err) {
    if (err.isBusinessError) {
      return { success: false, message: err.message };
    }
    throw err;
  }
}

async function createManualGroup({ mentorId, prodiId, pembinaId, namaKelompok }, user) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Tidak ada periode akademik aktif.' };
  }

  const scope = buildAccessScope(user);
  if (scope.isFakultasAdmin && !scope.fakultasId) {
    return { success: false, message: 'Akun Admin Fakultas Anda belum terikat pada fakultas manapun.' };
  }

  const cleanName = String(namaKelompok || '').trim();
  if (cleanName.length < 3) {
    return { success: false, message: 'Nama kelompok minimal 3 karakter.' };
  }

  try {
    const res = await kelompokRepository.createManualKelompok({
      periodeId: activePeriode.id,
      mentorId: parseInt(mentorId, 10),
      prodiId: prodiId ? parseInt(prodiId, 10) : null,
      pembinaId: pembinaId ? parseInt(pembinaId, 10) : null,
      namaKelompok: cleanName,
      fakultasIdFilter: scope.isFakultasAdmin ? scope.fakultasId : null
    });

    await notifService.notifyUsers(
      [{ userId: res.mentorUserId, email: res.mentorEmail, no_hp: res.mentorHp }],
      {
        judul: 'Penugasan Kelompok Baru',
        pesan: `Anda ditugaskan membina kelompok ${cleanName} (${res.kategoriGender}).`,
        tipe: 'kelompok',
        tautanUrl: `/kelompok/${res.kelompokId}`,
        sendWhatsApp: true
      }
    );

    return { success: true, ...res, namaKelompok: cleanName };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return { success: false, message: `Nama kelompok "${cleanName}" sudah ada pada periode ini.` };
    }
    if (err.isBusinessError) {
      return { success: false, message: err.message };
    }
    throw err;
  }
}

async function moveMember({ anggotaId, targetKelompokId }, user) {
  const scope = buildAccessScope(user);
  const fakultasIdFilter = scope.isFakultasAdmin ? (scope.fakultasId || -1) : null;

  try {
    const { current, target } = await kelompokRepository.moveMemberTransaction({
      anggotaId: parseInt(anggotaId, 10),
      targetKelompokId: parseInt(targetKelompokId, 10),
      fakultasIdFilter
    });

    await notifService.notifyUsers(
      [{ userId: current.user_id, email: current.email, no_hp: current.no_hp }],
      {
        judul: 'Perpindahan Kelompok Asistensi',
        pesan: `Anda telah dipindahkan dari ${current.old_kelompok_nama} ke kelompok ${target.nama_kelompok} (Asisten: ${target.mentor_nama}).`,
        tipe: 'kelompok',
        tautanUrl: `/kelompok/${target.id}`,
        sendWhatsApp: true
      }
    );

    return { success: true, current, target };
  } catch (err) {
    if (err.isBusinessError) {
      return { success: false, message: err.message };
    }
    throw err;
  }
}

async function changeGroupMentor({ kelompokId, newMentorId }, user) {
  const scope = buildAccessScope(user);
  const fakultasIdFilter = scope.isFakultasAdmin ? (scope.fakultasId || -1) : null;

  try {
    const { kelompok, newMentor } = await kelompokRepository.changeGroupMentorTransaction({
      kelompokId: parseInt(kelompokId, 10),
      newMentorId: parseInt(newMentorId, 10),
      fakultasIdFilter
    });

    await notifService.notifyUsers(
      [{ userId: newMentor.user_id, email: newMentor.email, no_hp: newMentor.no_hp }],
      {
        judul: 'Penugasan Penggantian Asisten',
        pesan: `Anda ditetapkan sebagai asisten pembina untuk kelompok ${kelompok.nama_kelompok}.`,
        tipe: 'kelompok',
        tautanUrl: `/kelompok/${kelompok.id}`,
        sendWhatsApp: true
      }
    );

    return { success: true, kelompok, newMentor };
  } catch (err) {
    if (err.isBusinessError) {
      return { success: false, message: err.message };
    }
    throw err;
  }
}

async function generateFakultasLink(user, payload) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Belum ada periode akademik aktif.' };
  }

  const scope = buildAccessScope(user);
  const requestedFakId = parseInt(payload.fakultas_id, 10);
  const targetFakId = scope.isFakultasAdmin ? scope.fakultasId : requestedFakId;

  if (!targetFakId) {
    return { success: false, message: 'Fakultas tidak valid.' };
  }

  try {
    const res = await kelompokRepository.upsertFakultasGroupingLink({
      periodeId: activePeriode.id,
      fakultasId: targetFakId,
      judulTautan: payload.judul_tautan,
      batasWaktu: payload.batas_waktu || null,
      createdBy: user.id
    });
    return { success: true, ...res };
  } catch (err) {
    if (err.isBusinessError) {
      return { success: false, message: err.message };
    }
    throw err;
  }
}

async function getFacultyLinkPortalData(token) {
  const data = await kelompokRepository.getGroupingLinkDetailByToken(token);
  if (!data || data.linkRow.is_active !== 1) {
    return null;
  }
  return data;
}

async function submitFacultyGroupingCsv(token, csvContent) {
  const data = await kelompokRepository.getGroupingLinkDetailByToken(token);
  if (!data || data.linkRow.is_active !== 1) {
    return { success: false, message: 'Tautan pendataan pengelompokan tidak valid atau sudah dinonaktifkan.' };
  }

  if (data.linkRow.batas_waktu && new Date(data.linkRow.batas_waktu) < new Date()) {
    return { success: false, message: 'Batas waktu unggah pengelompokan untuk fakultas ini telah berakhir.' };
  }

  const records = parseSimpleCsv(csvContent);
  if (records.length === 0) {
    return { success: false, message: 'Data CSV kosong atau format header tidak terbaca.' };
  }

  try {
    const result = await kelompokRepository.processFacultyGroupingCsv(data.linkRow, records);
    return {
      success: true,
      fakultas: data.linkRow.nama_fakultas,
      ...result
    };
  } catch (err) {
    if (err.isBusinessError) {
      return { success: false, message: err.message };
    }
    throw err;
  }
}

module.exports = {
  getKelompokIndexData,
  getKelompokDetailData,
  runAutoGrouping,
  createManualGroup,
  moveMember,
  changeGroupMentor,
  generateFakultasLink,
  getFacultyLinkPortalData,
  submitFacultyGroupingCsv
};