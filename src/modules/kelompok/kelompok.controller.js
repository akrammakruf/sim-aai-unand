const kelompokService = require('./kelompok.service');
const auditService = require('../audit-archive/audit.service');

async function index(req, res) {
  const data = await kelompokService.getKelompokIndexData(
    req.session.user,
    req.userPermissions,
    req.query
  );

  const baseUrl = `${req.protocol}://${req.get('host')}`;

  return res.render('kelompok/views/index', {
    title: 'Kelompok Asistensi Agama Islam',
    layout: '../shared-views/layouts/app',
    baseUrl,
    ...data
  });
}

async function detail(req, res) {
  const data = await kelompokService.getKelompokDetailData(
    req.params.id,
    req.session.user,
    req.userPermissions
  );

  if (data.status === 404) {
    return res.status(404).render('errors/404', { title: 'Kelompok Tidak Ditemukan', layout: false });
  }
  if (data.status === 403) {
    return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
  }

  return res.render('kelompok/views/detail', {
    title: `Kelompok ${data.kelompok.nama_kelompok}`,
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function autoGroup(req, res) {
  const result = await kelompokService.runAutoGrouping(req.body.target_size, req.session.user);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/kelompok');
  }

  auditService.recordAudit(req, {
    aksi: 'AUTO_GROUP_KELOMPOK',
    modul: 'kelompok',
    dataBaru: {
      peserta_ditempatkan: result.totalAssigned,
      kelompok_baru_dibentuk: result.totalNewGroups
    }
  });

  req.session.flash = {
    type: 'success',
    message: `Pembagian otomatis berhasil: ${result.totalAssigned} peserta ditempatkan pada kelompok 1 Prodi & 1 Pembina (${result.totalNewGroups} kelompok baru dibentuk).`
  };
  return res.redirect('/kelompok');
}

async function storeManual(req, res) {
  const result = await kelompokService.createManualGroup(
    {
      mentorId: req.body.mentor_id,
      prodiId: req.body.prodi_id,
      pembinaId: req.body.pembina_id,
      namaKelompok: req.body.nama_kelompok
    },
    req.session.user
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/kelompok');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_MANUAL_KELOMPOK',
    modul: 'kelompok',
    recordId: result.kelompokId,
    dataBaru: { nama_kelompok: result.namaKelompok, kategori: result.kategoriGender }
  });

  req.session.flash = {
    type: 'success',
    message: `Kelompok ${result.namaKelompok} (${result.kategoriGender}) berhasil dibuat.`
  };
  return res.redirect('/kelompok');
}

async function generateLink(req, res) {
  const result = await kelompokService.generateFakultasLink(req.session.user, req.body);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/kelompok');
  }

  auditService.recordAudit(req, {
    aksi: 'GENERATE_FAKULTAS_GROUPING_LINK',
    modul: 'kelompok',
    dataBaru: { fakultas: result.fakultas.kode_fakultas }
  });

  req.session.flash = {
    type: 'success',
    message: `Link pendataan pengelompokan untuk ${result.fakultas.nama_fakultas} berhasil diterbitkan dan siap dibagikan.`
  };
  return res.redirect('/kelompok');
}

async function showPendataanLink(req, res) {
  const data = await kelompokService.getFacultyLinkPortalData(req.params.token);
  if (!data) {
    return res.status(404).render('errors/404', { title: 'Tautan Tidak Valid', layout: false });
  }

  return res.render('kelompok/views/pendataan-link', {
    title: data.linkRow.judul_tautan,
    layout: '../shared-views/layouts/auth',
    ...data
  });
}

async function submitPendataanLink(req, res) {
  const token = req.params.token;
  const result = await kelompokService.submitFacultyGroupingCsv(token, req.body.csv_content);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect(`/kelompok/pendataan/${token}`);
  }

  auditService.recordAudit(req, {
    aksi: 'UPLOAD_CSV_PENGELOMPOKAN_FAKULTAS',
    modul: 'kelompok',
    dataBaru: {
      fakultas: result.fakultas,
      peserta_ditempatkan: result.assignedCount,
      kelompok_baru: result.createdGroups
    }
  });

  req.session.flash = {
    type: 'success',
    message: `Unggah pengelompokan ${result.fakultas} berhasil! ${result.assignedCount} peserta ditempatkan (${result.createdGroups} kelompok baru dibuat).`
  };
  return res.redirect(`/kelompok/pendataan/${token}`);
}

async function moveMember(req, res) {
  const kelompokId = req.params.id;
  const result = await kelompokService.moveMember(
    {
      anggotaId: req.body.anggota_id,
      targetKelompokId: req.body.target_kelompok_id
    },
    req.session.user
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect(`/kelompok/${kelompokId}`);
  }

  auditService.recordAudit(req, {
    aksi: 'OVERRIDE_MOVE_MEMBER',
    modul: 'kelompok',
    recordId: result.current.anggota_id,
    dataLama: { nim: result.current.nim, kelompok: result.current.old_kelompok_nama },
    dataBaru: { nim: result.current.nim, kelompok: result.target.nama_kelompok }
  });

  req.session.flash = {
    type: 'success',
    message: `${result.current.nama_lengkap} berhasil dipindahkan ke kelompok ${result.target.nama_kelompok}.`
  };
  return res.redirect(`/kelompok/${kelompokId}`);
}

async function changeMentor(req, res) {
  const kelompokId = req.params.id;
  const result = await kelompokService.changeGroupMentor(
    {
      kelompokId,
      newMentorId: req.body.new_mentor_id
    },
    req.session.user
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect(`/kelompok/${kelompokId}`);
  }

  auditService.recordAudit(req, {
    aksi: 'OVERRIDE_CHANGE_MENTOR',
    modul: 'kelompok',
    recordId: kelompokId,
    dataLama: { mentor: result.kelompok.old_mentor_nama },
    dataBaru: { mentor: result.newMentor.nama_lengkap }
  });

  req.session.flash = {
    type: 'success',
    message: `Asisten kelompok ${result.kelompok.nama_kelompok} berhasil diganti menjadi ${result.newMentor.nama_lengkap}.`
  };
  return res.redirect(`/kelompok/${kelompokId}`);
}

module.exports = {
  index,
  detail,
  autoGroup,
  storeManual,
  generateLink,
  showPendataanLink,
  submitPendataanLink,
  moveMember,
  changeMentor
};