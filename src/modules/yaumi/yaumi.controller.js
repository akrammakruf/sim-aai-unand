const yaumiService = require('./yaumi.service');
const auditService = require('../audit-archive/audit.service');

async function index(req, res) {
  const data = await yaumiService.getYaumiPageData(req.session.user, req.userPermissions, req.query);
  return res.render('yaumi/views/index', {
    title: 'Amalan Yaumi Pekanan',
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function createSesi(req, res) {
  const result = await yaumiService.createSesiDraft(req.session.user, req.body);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/yaumi');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_DRAFT_SESI_YAUMI',
    modul: 'yaumi',
    recordId: result.sesiId,
    dataBaru: { judul_pekan: result.judulPekan }
  });

  req.session.flash = {
    type: 'success',
    message: `Draft "${result.judulPekan}" berhasil dibuat. Klik tombol "Oke & Share Sekarang" untuk membagikannya.`
  };
  return res.redirect('/yaumi');
}

async function publishSesi(req, res) {
  const result = await yaumiService.publishSesi(req.params.id);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/yaumi');
  }

  auditService.recordAudit(req, {
    aksi: 'PUBLISH_SESI_YAUMI',
    modul: 'yaumi',
    recordId: req.params.id,
    dataBaru: { judul_pekan: result.judulPekan, status: 'published' }
  });

  req.session.flash = {
    type: 'success',
    message: `"${result.judulPekan}" resmi diterbitkan dan dibagikan ke Mentor serta Peserta!`
  };
  return res.redirect('/yaumi');
}

async function closeSesi(req, res) {
  await yaumiService.closeSesi(req.params.id);
  req.session.flash = { type: 'success', message: 'Sesi pengisian Amalan Yaumi ditutup.' };
  return res.redirect('/yaumi');
}

async function submitYaumi(req, res) {
  const result = await yaumiService.submitYaumiForm(req.session.user, req.body);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/yaumi');
  }

  req.session.flash = {
    type: 'success',
    message: 'Laporan Amalan Yaumi pekanan berhasil dikirim dan tercatat lengkap.'
  };
  return res.redirect(`/yaumi?sesi_id=${result.sesiId}`);
}

async function exportCsv(req, res) {
  const result = await yaumiService.exportCsvReport(req.session.user, req.userPermissions, req.query);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/yaumi');
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  return res.status(200).send(result.csvContent);
}

module.exports = {
  index,
  createSesi,
  publishSesi,
  closeSesi,
  submitYaumi,
  exportCsv
};