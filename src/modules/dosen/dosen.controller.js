const dosenService = require('./dosen.service');
const auditService = require('../audit-archive/audit.service');

async function index(req, res) {
  const data = await dosenService.getDosenPageData(req.session.user, req.userPermissions, req.query);
  return res.render('dosen/views/index', {
    title: 'Pembina / Dosen PAI & Rekap Nilai Akhir',
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function storeDosen(req, res) {
  const result = await dosenService.registerDosen(req.body, req.session.user);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dosen');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_PEMBINA_DOSEN',
    modul: 'dosen',
    recordId: result.id,
    dataBaru: { nip: result.nip, nama: result.namaLengkap }
  });

  req.session.flash = {
    type: 'success',
    message: `Akun Pembina/Dosen ${result.namaLengkap} berhasil dibuat (Username & Password awal: ${result.nip}).`
  };
  return res.redirect('/dosen');
}

async function assignMentor(req, res) {
  const result = await dosenService.linkMentorPj(req.body, req.session.user);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dosen');
  }

  req.session.flash = { type: 'success', message: 'Asisten PJ berhasil ditugaskan kepada Pembina / Dosen PAI.' };
  return res.redirect('/dosen');
}

async function inputGrade(req, res) {
  const result = await dosenService.submitPracticeGrade(
    req.session.user,
    req.userPermissions,
    req.params.pendaftaranId,
    req.body
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dosen');
  }

  req.session.flash = {
    type: 'success',
    message: `Nilai praktik pertemuan berhasil disimpan! Rata-rata Nilai Akhir saat ini: ${result.rataMentor}.`
  };
  return res.redirect('/dosen');
}

async function exportCsv(req, res) {
  const result = await dosenService.exportNilaiMentorCsv(req.session.user, req.userPermissions, req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  return res.status(200).send(result.csvContent);
}

module.exports = {
  index,
  storeDosen,
  assignMentor,
  inputGrade,
  exportCsv
};