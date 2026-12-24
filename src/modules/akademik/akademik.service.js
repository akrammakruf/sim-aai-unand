const akademikRepository = require('./akademik.repository');
const auditRepository = require('../audit-archive/audit.repository');
const { appCache, invalidatePrefix } = require('../../core/config/cache');

async function getCachedActivePeriode() {
  const cacheKey = 'master_active_periode';
  const cached = appCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const active = await akademikRepository.getActivePeriode();
  appCache.set(cacheKey, active, 120);
  return active;
}

async function getCachedFakultasProdi() {
  const cacheKey = 'master_fakultas_prodi';
  const cached = appCache.get(cacheKey);
  if (cached) return cached;

  const data = await akademikRepository.getAllFakultasWithProdi();
  appCache.set(cacheKey, data, 300);
  return data;
}

async function listPeriode() {
  return akademikRepository.findAllPeriode();
}

async function addPeriode({ tahunAjaran, semester, batasHariLaporan }) {
  const cleanTahun = String(tahunAjaran || '').trim();
  if (!/^\d{4}\/\d{4}$/.test(cleanTahun)) {
    return { success: false, message: 'Format Tahun Ajaran harus YYYY/YYYY (contoh: 2026/2027).' };
  }
  if (!['Ganjil', 'Genap'].includes(semester)) {
    return { success: false, message: 'Semester harus Ganjil atau Genap.' };
  }

  const batas = Math.min(Math.max(parseInt(batasHariLaporan, 10) || 3, 1), 14);

  try {
    const id = await akademikRepository.createPeriode({
      tahunAjaran: cleanTahun,
      semester,
      batasHariLaporan: batas
    });
    return { success: true, id, data: { tahun_ajaran: cleanTahun, semester, batas_hari_laporan: batas } };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return { success: false, message: `Periode ${cleanTahun} (${semester}) sudah terdaftar.` };
    }
    throw err;
  }
}

async function setPeriodeAktif(periodeId) {
  const target = await akademikRepository.findPeriodeById(periodeId);
  if (!target) {
    return { success: false, message: 'Data periode akademik tidak ditemukan.' };
  }
  if (target.status === 'arsip') {
    return { success: false, message: 'Periode yang sudah diarsipkan tidak dapat diaktifkan kembali.' };
  }

  const { deactivatedCount } = await akademikRepository.activatePeriodeAtomically(periodeId);
  invalidatePrefix('master_active_periode');

  return {
    success: true,
    target,
    deactivatedCount
  };
}

async function selesaikanPeriode(periodeId) {
  const target = await akademikRepository.findPeriodeById(periodeId);
  if (!target || target.status !== 'aktif') {
    return { success: false, message: 'Hanya periode berstatus aktif yang dapat ditutup.' };
  }

  const { deactivatedCount } = await akademikRepository.closePeriode(periodeId);
  invalidatePrefix('master_active_periode');

  return {
    success: true,
    target,
    deactivatedCount
  };
}

async function arsipkanPeriode(periodeId) {
  const target = await akademikRepository.findPeriodeById(periodeId);
  if (!target) {
    return { success: false, message: 'Periode akademik tidak ditemukan.' };
  }
  if (target.status !== 'selesai') {
    return {
      success: false,
      message: 'Periode harus berstatus SELESAI terlebih dahulu sebelum dipindahkan ke Cold Archive.'
    };
  }

  const stats = await auditRepository.executeColdArchivePeriode(periodeId);
  return {
    success: true,
    target,
    stats
  };
}

async function addFakultas({ kodeFakultas, namaFakultas }) {
  const kode = String(kodeFakultas || '').trim().toUpperCase();
  const nama = String(namaFakultas || '').trim();

  if (!kode || !nama) {
    return { success: false, message: 'Kode dan Nama Fakultas wajib diisi.' };
  }

  try {
    const id = await akademikRepository.createFakultas({ kodeFakultas: kode, namaFakultas: nama });
    invalidatePrefix('master_fakultas_prodi');
    return { success: true, id, data: { kode_fakultas: kode, nama_fakultas: nama } };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return { success: false, message: `Kode fakultas ${kode} sudah digunakan.` };
    }
    throw err;
  }
}

async function addProdi({ fakultasId, namaProdi }) {
  const nama = String(namaProdi || '').trim();
  if (!fakultasId || !nama) {
    return { success: false, message: 'Fakultas dan Nama Program Studi wajib diisi.' };
  }

  const id = await akademikRepository.createProdi({ fakultasId, namaProdi: nama });
  invalidatePrefix('master_fakultas_prodi');
  return { success: true, id, data: { fakultas_id: fakultasId, nama_prodi: nama } };
}

module.exports = {
  getCachedActivePeriode,
  getCachedFakultasProdi,
  listPeriode,
  addPeriode,
  setPeriodeAktif,
  selesaikanPeriode,
  arsipkanPeriode,
  addFakultas,
  addProdi
};