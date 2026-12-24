let bcrypt;
try {
  bcrypt = require('bcryptjs');
} catch (e) {
  bcrypt = require('bcrypt');
}

const mentorRepository = require('./mentor.repository');
const akademikService = require('../akademik/akademik.service');
const { buildAccessScope } = require('../../core/middlewares/rbac');

async function getMentorIndexData(query, currentUser) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const { fakultas: allFakultas, prodi: allProdi } = await akademikService.getCachedFakultasProdi();
  const scope = buildAccessScope(currentUser);

  const fakultas = scope.isFakultasAdmin
    ? allFakultas.filter((f) => Number(f.id) === Number(scope.fakultasId))
    : allFakultas;
  const prodi = scope.isFakultasAdmin
    ? allProdi.filter((p) => Number(p.fakultas_id) === Number(scope.fakultasId))
    : allProdi;

  const filters = {
    jenis_kelamin: String(query.jenis_kelamin || '').trim(),
    status_aktif: query.status_aktif !== undefined ? String(query.status_aktif).trim() : '',
    search: String(query.search || '').trim()
  };

  const mentorList = await mentorRepository.findAllMentors({
    activePeriodeId: activePeriode ? activePeriode.id : 0,
    fakultasIdFilter: scope.isFakultasAdmin ? (scope.fakultasId || -1) : null,
    jenisKelamin: filters.jenis_kelamin,
    statusAktif: filters.status_aktif,
    search: filters.search
  });

  const stats = {
    total: mentorList.length,
    aktifIkhwan: mentorList.filter((m) => m.status_aktif === 1 && m.jenis_kelamin === 'L').length,
    aktifAkhwat: mentorList.filter((m) => m.status_aktif === 1 && m.jenis_kelamin === 'P').length,
    totalKapasitasAktif: mentorList
      .filter((m) => m.status_aktif === 1)
      .reduce((acc, m) => acc + Number(m.kapasitas_maks || 0), 0)
  };

  return {
    activePeriode,
    isFakultasAdmin: scope.isFakultasAdmin,
    fakultas,
    prodi,
    mentorList,
    stats,
    filters
  };
}

async function addMentor(payload, currentUser) {
  const scope = buildAccessScope(currentUser);
  if (scope.isFakultasAdmin && !scope.fakultasId) {
    return { success: false, message: 'Akun Admin Fakultas Anda belum terikat pada fakultas manapun.' };
  }

  const nim = String(payload.nim || '').trim().toUpperCase();
  const namaLengkap = String(payload.nama_lengkap || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const jenisKelamin = String(payload.jenis_kelamin || '').trim().toUpperCase();
  const prodiId = parseInt(payload.prodi_id, 10);
  const noHp = String(payload.no_hp || '').trim();
  const kapasitasMaks = Math.min(Math.max(parseInt(payload.kapasitas_maks, 10) || 15, 3), 30);

  if (!/^[A-Z0-9]{6,20}$/.test(nim)) {
    return { success: false, message: 'Format NIM asisten tidak valid (6-20 karakter alfanumerik).' };
  }
  if (namaLengkap.length < 3) {
    return { success: false, message: 'Nama lengkap asisten minimal 3 karakter.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, message: 'Format email tidak valid.' };
  }
  if (!['L', 'P'].includes(jenisKelamin)) {
    return { success: false, message: 'Jenis kelamin asisten harus Ikhwan (L) atau Akhwat (P).' };
  }
  if (!prodiId) {
    return { success: false, message: 'Program studi wajib dipilih.' };
  }

  const prodiRow = await mentorRepository.findProdiById(prodiId);
  if (!prodiRow) {
    return { success: false, message: 'Program studi tidak ditemukan.' };
  }
  if (scope.isFakultasAdmin && Number(prodiRow.fakultas_id) !== Number(scope.fakultasId)) {
    return { success: false, message: 'Akses ditolak: Program studi berada di luar fakultas Anda.' };
  }

  const passwordHash = await bcrypt.hash(nim, 10);

  try {
    const id = await mentorRepository.createMentorWithUser({
      nim,
      namaLengkap,
      email,
      jenisKelamin,
      prodiId,
      fakultasId: prodiRow.fakultas_id,
      noHp,
      kapasitasMaks,
      passwordHash
    });

    return {
      success: true,
      id,
      data: { nim, nama_lengkap: namaLengkap, jenis_kelamin: jenisKelamin, kapasitas_maks: kapasitasMaks }
    };
  } catch (err) {
    if (err.isBusinessError) {
      return { success: false, message: err.message };
    }
    throw err;
  }
}

async function editMentor(mentorId, payload, currentUser) {
  const existing = await mentorRepository.findMentorById(mentorId);
  if (!existing) {
    return { success: false, message: 'Data asisten tidak ditemukan.' };
  }

  const scope = buildAccessScope(currentUser);
  if (scope.isFakultasAdmin && Number(existing.fakultas_id) !== Number(scope.fakultasId)) {
    return { success: false, message: 'Akses ditolak: Asisten tersebut terdaftar di fakultas lain.' };
  }

  const namaLengkap = String(payload.nama_lengkap || '').trim();
  const prodiId = parseInt(payload.prodi_id, 10) || existing.prodi_id;
  const noHp = String(payload.no_hp || '').trim();
  const kapasitasMaks = Math.min(Math.max(parseInt(payload.kapasitas_maks, 10) || 15, 3), 30);
  const statusAktif = String(payload.status_aktif) === '1' ? 1 : 0;

  if (namaLengkap.length < 3) {
    return { success: false, message: 'Nama lengkap asisten minimal 3 karakter.' };
  }

  const prodiRow = await mentorRepository.findProdiById(prodiId);
  if (!prodiRow) {
    return { success: false, message: 'Program studi tujuan tidak valid.' };
  }
  if (scope.isFakultasAdmin && Number(prodiRow.fakultas_id) !== Number(scope.fakultasId)) {
    return { success: false, message: 'Akses ditolak: Program studi tujuan berada di luar fakultas Anda.' };
  }

  await mentorRepository.updateMentor(mentorId, {
    namaLengkap,
    prodiId,
    fakultasId: prodiRow.fakultas_id,
    noHp,
    kapasitasMaks,
    statusAktif
  });

  return {
    success: true,
    dataLama: {
      nama_lengkap: existing.nama_lengkap,
      kapasitas_maks: existing.kapasitas_maks,
      status_aktif: existing.status_aktif
    },
    dataBaru: {
      nama_lengkap: namaLengkap,
      kapasitas_maks: kapasitasMaks,
      status_aktif: statusAktif
    }
  };
}

module.exports = {
  getMentorIndexData,
  addMentor,
  editMentor
};