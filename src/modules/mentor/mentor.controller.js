const mentorService = require('./mentor.service');
const auditService = require('../audit-archive/audit.service');

async function index(req, res) {
  const data = await mentorService.getMentorIndexData(req.query, req.session.user);
  return res.render('mentor/views/index', {
    title: 'Data Asisten & Kuota Binaan',
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function store(req, res) {
  const result = await mentorService.addMentor(req.body, req.session.user);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/mentor');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_MENTOR',
    modul: 'mentor',
    recordId: result.id,
    dataBaru: result.data
  });

  req.session.flash = {
    type: 'success',
    message: `Asisten ${result.data.nama_lengkap} (${result.data.nim}) berhasil ditambahkan (password awal = NIM).`
  };
  return res.redirect('/mentor');
}

async function update(req, res) {
  const result = await mentorService.editMentor(req.params.id, req.body, req.session.user);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/mentor');
  }

  auditService.recordAudit(req, {
    aksi: 'UPDATE_MENTOR',
    modul: 'mentor',
    recordId: req.params.id,
    dataLama: result.dataLama,
    dataBaru: result.dataBaru
  });

  req.session.flash = {
    type: 'success',
    message: 'Data dan kuota asisten berhasil diperbarui.'
  };
  return res.redirect('/mentor');
}

module.exports = {
  index,
  store,
  update
};