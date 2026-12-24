const pesertaService = require('./peserta.service');
const akademikService = require('../akademik/akademik.service');
const auditService = require('../audit-archive/audit.service');
const { buildSamplePesertaCsv } = require('../../core/utils/csvHelper');
const { buildAccessScope } = require('../../core/middlewares/rbac');

async function index(req, res) {
  const data = await pesertaService.getPesertaIndexData(req.query, req.session.user);

  const params = new URLSearchParams();
  if (data.filters.status_verifikasi) params.set('status_verifikasi', data.filters.status_verifikasi);
  if (data.filters.jenis_kelamin) params.set('jenis_kelamin', data.filters.jenis_kelamin);
  if (data.filters.fakultas_id) params.set('fakultas_id', data.filters.fakultas_id);
  if (data.filters.search) params.set('search', data.filters.search);

  return res.render('peserta/views/index', {
    title: 'Data Mahasiswa Peserta',
    layout: '../shared-views/layouts/app',
    ...data,
    queryString: params.toString()
  });
}

async function verify(req, res) {
  const result = await pesertaService.verifySinglePeserta(
    req.params.id,
    req.body.status_verifikasi,
    req.session.user
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/peserta');
  }

  auditService.recordAudit(req, {
    aksi: 'VERIFY_PESERTA',
    modul: 'peserta',
    recordId: result.detail.pendaftaran_id,
    dataLama: { nim: result.detail.nim, status_verifikasi: result.statusLama },
    dataBaru: { nim: result.detail.nim, status_verifikasi: result.statusBaru }
  });

  req.session.flash = {
    type: 'success',
    message: `Status pendaftaran ${result.detail.nama_lengkap} (${result.detail.nim}) diubah menjadi ${result.statusBaru.toUpperCase()}.`
  };
  return res.redirect('/peserta');
}

async function verifyBulk(req, res) {
  const result = await pesertaService.verifyAllPending(req.session.user);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/peserta');
  }

  auditService.recordAudit(req, {
    aksi: 'BULK_VERIFY_PESERTA',
    modul: 'peserta',
    dataBaru: { total_diverifikasi: result.updatedCount }
  });

  req.session.flash = {
    type: 'success',
    message: `${result.updatedCount} pendaftaran mahasiswa berstatus pending berhasil diverifikasi sekaligus.`
  };
  return res.redirect('/peserta');
}

function downloadTemplate(req, res) {
  const csvContent = buildSamplePesertaCsv();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="template_impor_peserta_aai.csv"');
  return res.send('\uFEFF' + csvContent);
}

async function showImport(req, res) {
  delete req.session.csvImportPreview;
  const scope = buildAccessScope(req.session.user);
  const { prodi } = await akademikService.getCachedFakultasProdi();
  const scopedProdi = scope.isFakultasAdmin
    ? prodi.filter((p) => Number(p.fakultas_id) === Number(scope.fakultasId))
    : prodi;

  return res.render('peserta/views/import', {
    title: 'Impor Massal Peserta (CSV)',
    layout: '../shared-views/layouts/app',
    prodiList: scopedProdi,
    previewData: null
  });
}

async function previewImport(req, res) {
  if (!req.file) {
    req.session.flash = { type: 'error', message: 'Harap pilih file .CSV terlebih dahulu.' };
    return res.redirect('/peserta/import');
  }

  const result = await pesertaService.previewCsvImport(req.file.buffer, req.session.user);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/peserta/import');
  }

  req.session.csvImportPreview = {
    periodeId: result.periodeId,
    validRowsForCommit: result.validRowsForCommit
  };

  const scope = buildAccessScope(req.session.user);
  const { prodi } = await akademikService.getCachedFakultasProdi();
  const scopedProdi = scope.isFakultasAdmin
    ? prodi.filter((p) => Number(p.fakultas_id) === Number(scope.fakultasId))
    : prodi;

  return res.render('peserta/views/import', {
    title: 'Pratinjau Hasil Validasi CSV',
    layout: '../shared-views/layouts/app',
    prodiList: scopedProdi,
    previewData: result
  });
}

async function commitImport(req, res) {
  const staged = req.session.csvImportPreview;
  delete req.session.csvImportPreview;

  if (!staged || !staged.validRowsForCommit || staged.validRowsForCommit.length === 0) {
    req.session.flash = {
      type: 'warning',
      message: 'Sesi pratinjau impor tidak ditemukan atau tidak memiliki baris valid. Silakan unggah ulang CSV.'
    };
    return res.redirect('/peserta/import');
  }

  const result = await pesertaService.executeCsvCommit(staged.periodeId, staged.validRowsForCommit);

  auditService.recordAudit(req, {
    aksi: 'IMPORT_CSV_PESERTA',
    modul: 'peserta',
    dataBaru: {
      periode_id: staged.periodeId,
      peserta_baru: result.createdNewCount,
      peserta_mengulang: result.retakeCount
    }
  });

  req.session.flash = {
    type: 'success',
    message: `Impor berhasil: ${result.createdNewCount} peserta baru & ${result.retakeCount} peserta mengulang telah ditambahkan dan terverifikasi.`
  };
  return res.redirect('/peserta');
}

module.exports = {
  index,
  verify,
  verifyBulk,
  downloadTemplate,
  showImport,
  previewImport,
  commitImport
};