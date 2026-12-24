const dosenRepository = require('./dosen.repository');
const akademikService = require('../akademik/akademik.service');
const { buildSafeCsv } = require('../../core/utils/csvSanitizer');
const { buildAccessScope } = require('../../core/middlewares/rbac');

async function getDosenPageData(user, permissionsSet, query) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const scope = buildAccessScope(user);

  const canManageDosen = scope.isUnivAdmin || scope.isFakultasAdmin || permissionsSet.has('yaumi.manage') || permissionsSet.has('rbac.manage');
  const isPembina = !canManageDosen && (user.kode_role === 'pembina' || user.kode_role === 'dosen');
  const isMentor = !canManageDosen && !isPembina && user.kode_role === 'mentor';
  const canGradePractice = isMentor && permissionsSet.has('dosen.grade');
  const search = String(query.search || '').trim();

  if (!activePeriode) {
    return {
      activePeriode: null,
      isAdmin: canManageDosen,
      canGradePractice,
      dosenProfile: null,
      dosenList: [],
      mentorOptions: [],
      fakultasOptions: [],
      studentList: [],
      search
    };
  }

  let dosenProfile = null;
  let dosenIdFilter = null;
  let mentorIdFilter = null;
  const fakultasIdFilter = scope.isFakultasAdmin ? (scope.fakultasId || -1) : null;

  if (isPembina) {
    dosenProfile = await dosenRepository.findDosenByUserId(user.id);
    dosenIdFilter = dosenProfile ? dosenProfile.id : -1;
  } else if (isMentor) {
    const mentorProfile = await dosenRepository.findMentorByUserId(user.id);
    mentorIdFilter = mentorProfile ? mentorProfile.id : -1;
  }

  const [dosenList, mentorOptions, fakultasOptions, studentList] = await Promise.all([
    dosenRepository.getAllDosenWithMappings(activePeriode.id, fakultasIdFilter),
    canManageDosen ? dosenRepository.getAvailableMentorsForAssignment(activePeriode.id, fakultasIdFilter) : Promise.resolve([]),
    canManageDosen ? dosenRepository.getFakultasOptions(fakultasIdFilter) : Promise.resolve([]),
    dosenRepository.getStudentsWithPracticeGrades({
      periodeId: activePeriode.id,
      dosenIdFilter,
      mentorIdFilter,
      fakultasIdFilter,
      search
    })
  ]);

  const filteredDosenList = canManageDosen
    ? dosenList
    : dosenList.filter((d) => dosenProfile && Number(d.id) === Number(dosenProfile.id));

  return {
    activePeriode,
    isAdmin: canManageDosen,
    canGradePractice,
    dosenProfile,
    dosenList: filteredDosenList,
    mentorOptions,
    fakultasOptions,
    studentList,
    search
  };
}

async function registerDosen(body, currentUser) {
  const scope = buildAccessScope(currentUser);
  const nip = String(body.nip || '').trim();
  const namaLengkap = String(body.nama_lengkap || '').trim();
  const email = String(body.email || '').trim();
  const noHp = String(body.no_hp || '').trim();

  let fakultasId = body.fakultas_id ? Number(body.fakultas_id) : null;
  if (scope.isFakultasAdmin) {
    if (!scope.fakultasId) {
      return { success: false, message: 'Akun Admin Fakultas Anda belum terikat pada fakultas manapun.' };
    }
    fakultasId = scope.fakultasId;
  }

  if (!nip || !namaLengkap || !email) {
    return { success: false, message: 'NIP, Nama Lengkap, dan Email Pembina/Dosen wajib diisi.' };
  }

  try {
    const id = await dosenRepository.createDosenAccount({
      nip,
      namaLengkap,
      email,
      noHp,
      fakultasId,
      passwordPlain: nip
    });
    return { success: true, id, namaLengkap, nip };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return { success: false, message: 'NIP atau Email Pembina/Dosen sudah terdaftar.' };
    }
    throw err;
  }
}

async function linkMentorPj(body, currentUser) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) return { success: false, message: 'Tidak ada periode akademik aktif.' };

  const dosenId = Number(body.dosen_id);
  const mentorId = Number(body.mentor_id);
  if (!dosenId || !mentorId) {
    return { success: false, message: 'Pilih Pembina/Dosen PAI dan Asisten PJ terlebih dahulu.' };
  }

  const scope = buildAccessScope(currentUser);
  if (scope.isFakultasAdmin) {
    const check = await dosenRepository.verifyDosenAndMentorScope({
      dosenId,
      mentorId,
      fakultasId: scope.fakultasId
    });
    if (!check.valid) return { success: false, message: check.message };
  }

  await dosenRepository.assignMentorToDosen({
    periodeId: activePeriode.id,
    dosenId,
    mentorId
  });
  return { success: true };
}

async function submitPracticeGrade(user, permissionsSet, pendaftaranId, body) {
  const scope = buildAccessScope(user);
  if (scope.isUnivAdmin || scope.isFakultasAdmin || user.kode_role !== 'mentor') {
    return { success: false, message: 'Hanya Asisten pembina kelompok yang berhak menginput nilai praktik.' };
  }

  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Tidak ada periode akademik aktif.' };
  }

  const mentorProfile = await dosenRepository.findMentorByUserId(user.id);
  if (!mentorProfile) {
    return { success: false, message: 'Profil asisten tidak ditemukan.' };
  }

  const isOwned = await dosenRepository.isStudentMentoredByMentor({
    pendaftaranId: Number(pendaftaranId),
    mentorId: mentorProfile.id,
    periodeId: activePeriode.id
  });
  if (!isOwned) {
    return { success: false, message: 'Mahasiswa tersebut bukan anggota kelompok binaan Anda.' };
  }

  const jadwalId = Number(body.jadwal_id);
  const nilaiRaw = Number(body.nilai_praktik);

  if (!jadwalId) {
    return { success: false, message: 'Pilih jadwal pertemuan praktik terlebih dahulu.' };
  }
  if (Number.isNaN(nilaiRaw) || nilaiRaw < 0 || nilaiRaw > 100) {
    return { success: false, message: 'Nilai praktik harus berada pada rentang 0 hingga 100.' };
  }

  const rataMentor = await dosenRepository.savePracticeGradePerMeeting({
    pendaftaranId: Number(pendaftaranId),
    jadwalId,
    nilaiPraktik: Number(nilaiRaw.toFixed(2))
  });

  return { success: true, rataMentor };
}

async function exportNilaiMentorCsv(user, permissionsSet, query) {
  const pageData = await getDosenPageData(user, permissionsSet, query);
  const headers = [
    'No', 'NIM', 'Nama Mahasiswa', 'Fakultas', 'Kelompok',
    'Asisten PJ', 'Pembina / Dosen PAI', 'Kehadiran', 'Pekan Yaumi Terisi', 'Nilai Akhir Asistensi (Rata-rata Praktik)'
  ];

  const rows = pageData.studentList.map((s, idx) => [
    idx + 1,
    s.nim,
    s.nama_lengkap,
    s.kode_fakultas,
    s.nama_kelompok || '-',
    s.mentor_nama || '-',
    s.dosen_nama || '-',
    `${s.total_hadir}/${s.total_sesi}`,
    `${s.total_yaumi_isi} pekan`,
    s.rataNilaiMentor !== null ? s.rataNilaiMentor : 'Belum Dinilai'
  ]);

  return {
    success: true,
    filename: 'Rekap_Nilai_Akhir_Asistensi_AAI.csv',
    csvContent: buildSafeCsv(headers, rows)
  };
}

module.exports = {
  getDosenPageData,
  registerDosen,
  linkMentorPj,
  submitPracticeGrade,
  exportNilaiMentorCsv
};