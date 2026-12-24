const rekapService = require('./rekapitulasi.service');
const auditService = require('../audit-archive/audit.service');

async function index(req, res) {
  const data = await rekapService.getRekapitulasiIndexData(
    req.session.user,
    req.userPermissions,
    req.query
  );

  return res.render('rekapitulasi/views/index', {
    title: 'Rekapitulasi Kehadiran & Kelulusan',
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function exportCsv(req, res) {
  const result = await rekapService.generateExportCsv(
    req.session.user,
    req.userPermissions,
    req.query
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/rekapitulasi');
  }

  auditService.recordAudit(req, {
    aksi: 'EXPORT_REKAPITULASI_CSV',
    modul: 'rekapitulasi',
    dataBaru: {
      jenis: req.query.type === 'kelompok' ? 'kelompok' : 'peserta',
      jumlah_baris: result.recordCount
    }
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  return res.status(200).send(result.csvContent);
}

async function updateKelulusan(req, res) {
  const result = await rekapService.setPesertaKelulusan(
    req.params.pendaftaranId,
    req.body.status_kelulusan,
    req.session.user
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/rekapitulasi');
  }

  auditService.recordAudit(req, {
    aksi: 'UPDATE_STATUS_KELULUSAN',
    modul: 'rekapitulasi',
    recordId: req.params.pendaftaranId,
    dataBaru: { status_kelulusan: req.body.status_kelulusan }
  });

  req.session.flash = {
    type: 'success',
    message: `Status kelulusan peserta diperbarui menjadi ${String(req.body.status_kelulusan).toUpperCase().replace('_', ' ')}.`
  };
  return res.redirect('/rekapitulasi');
}

async function autoKelulusan(req, res) {
  const result = await rekapService.runAutoKelulusan(
    req.body.min_persentase,
    req.session.user
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/rekapitulasi');
  }

  auditService.recordAudit(req, {
    aksi: 'BATCH_EVALUASI_KELULUSAN',
    modul: 'rekapitulasi',
    dataBaru: {
      ambang_persen: result.minPersentase,
      lulus: result.countLulus,
      tidak_lulus: result.countTidakLulus
    }
  });

  req.session.flash = {
    type: 'success',
    message: `Evaluasi kelulusan otomatis (ambang >= ${result.minPersentase}%) selesai: ${result.countLulus} Lulus, ${result.countTidakLulus} Tidak Lulus.`
  };
  return res.redirect('/rekapitulasi');
}

module.exports = {
  index,
  exportCsv,
  updateKelulusan,
  autoKelulusan
};