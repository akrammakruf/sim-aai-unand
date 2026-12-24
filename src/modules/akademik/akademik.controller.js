const akademikService = require('./akademik.service');
const auditService = require('../audit-archive/audit.service');

async function indexPeriode(req, res) {
  const periodeList = await akademikService.listPeriode();
  return res.render('akademik/views/periode', {
    title: 'Manajemen Periode Akademik',
    layout: '../shared-views/layouts/app',
    periodeList
  });
}

async function storePeriode(req, res) {
  const result = await akademikService.addPeriode({
    tahunAjaran: req.body.tahun_ajaran,
    semester: req.body.semester,
    batasHariLaporan: req.body.batas_hari_laporan
  });

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/akademik/periode');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_PERIODE',
    modul: 'akademik',
    recordId: result.id,
    dataBaru: result.data
  });

  req.session.flash = {
    type: 'success',
    message: `Periode ${result.data.tahun_ajaran} (${result.data.semester}) berhasil ditambahkan.`
  };
  return res.redirect('/akademik/periode');
}

async function activatePeriode(req, res) {
  const result = await akademikService.setPeriodeAktif(req.params.id);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/akademik/periode');
  }

  auditService.recordAudit(req, {
    aksi: 'ACTIVATE_PERIODE',
    modul: 'akademik',
    recordId: result.target.id,
    dataLama: { status: result.target.status },
    dataBaru: { status: 'aktif', deactivated_alumni_accounts: result.deactivatedCount }
  });

  req.session.flash = {
    type: 'success',
    message: `Periode ${result.target.tahun_ajaran} (${result.target.semester}) kini AKTIF. (${result.deactivatedCount} akun peserta periode lama otomatis dinonaktifkan).`
  };
  return res.redirect('/akademik/periode');
}

async function closePeriode(req, res) {
  const result = await akademikService.selesaikanPeriode(req.params.id);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/akademik/periode');
  }

  auditService.recordAudit(req, {
    aksi: 'CLOSE_PERIODE',
    modul: 'akademik',
    recordId: result.target.id,
    dataLama: { status: 'aktif' },
    dataBaru: { status: 'selesai', deactivated_alumni_accounts: result.deactivatedCount }
  });

  req.session.flash = {
    type: 'success',
    message: `Periode ${result.target.tahun_ajaran} (${result.target.semester}) telah ditutup (${result.deactivatedCount} akun peserta dinonaktifkan).`
  };
  return res.redirect('/akademik/periode');
}

async function archivePeriode(req, res) {
  const result = await akademikService.arsipkanPeriode(req.params.id);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/akademik/periode');
  }

  auditService.recordAudit(req, {
    aksi: 'COLD_ARCHIVE_PERIODE',
    modul: 'akademik',
    recordId: result.target.id,
    dataLama: { status: 'selesai' },
    dataBaru: { status: 'arsip', ...result.stats }
  });

  req.session.flash = {
    type: 'success',
    message: `Pengarsipan selesai: ${result.stats.archivedAbsensiCount} baris absensi & ${result.stats.archivedLogsCount} log lama dipindahkan ke Cold Archive.`
  };
  return res.redirect('/akademik/periode');
}

async function indexFakultasProdi(req, res) {
  const { fakultas, prodi } = await akademikService.getCachedFakultasProdi();
  return res.render('akademik/views/fakultas-prodi', {
    title: 'Master Fakultas & Program Studi',
    layout: '../shared-views/layouts/app',
    fakultas,
    prodi
  });
}

async function storeFakultas(req, res) {
  const result = await akademikService.addFakultas({
    kodeFakultas: req.body.kode_fakultas,
    namaFakultas: req.body.nama_fakultas
  });

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/akademik/fakultas-prodi');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_FAKULTAS',
    modul: 'akademik',
    recordId: result.id,
    dataBaru: result.data
  });

  req.session.flash = { type: 'success', message: 'Data Fakultas berhasil ditambahkan.' };
  return res.redirect('/akademik/fakultas-prodi');
}

async function storeProdi(req, res) {
  const result = await akademikService.addProdi({
    fakultasId: req.body.fakultas_id,
    namaProdi: req.body.nama_prodi
  });

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/akademik/fakultas-prodi');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_PRODI',
    modul: 'akademik',
    recordId: result.id,
    dataBaru: result.data
  });

  req.session.flash = { type: 'success', message: 'Program Studi berhasil ditambahkan.' };
  return res.redirect('/akademik/fakultas-prodi');
}

module.exports = {
  indexPeriode,
  storePeriode,
  activatePeriode,
  closePeriode,
  archivePeriode,
  indexFakultasProdi,
  storeFakultas,
  storeProdi
};