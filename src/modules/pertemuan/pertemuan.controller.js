const pertemuanService = require('./pertemuan.service');
const auditService = require('../audit-archive/audit.service');

async function index(req, res) {
  const data = await pertemuanService.getPertemuanIndexData(
    req.session.user,
    req.userPermissions,
    req.query
  );

  return res.render('pertemuan/views/index', {
    title: 'Jadwal Pertemuan & Absensi',
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function store(req, res) {
  const result = await pertemuanService.scheduleNewPertemuan(
    req.session.user,
    req.userPermissions,
    req.body
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/pertemuan');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_JADWAL_PERTEMUAN',
    modul: 'pertemuan',
    recordId: result.pertemuanId,
    dataBaru: {
      kelompok: result.namaKelompok,
      pertemuan_ke: result.pertemuanKe,
      materi: result.topikMateri
    }
  });

  req.session.flash = {
    type: 'success',
    message: `Jadwal Pertemuan Ke-${result.pertemuanKe} (${result.namaKelompok}) berhasil diterbitkan.`
  };
  return res.redirect(`/pertemuan/${result.pertemuanId}`);
}

async function detail(req, res) {
  const data = await pertemuanService.getPertemuanDetailData(
    req.params.id,
    req.session.user,
    req.userPermissions
  );

  if (data.status === 404) {
    return res.status(404).render('errors/404', { title: 'Pertemuan Tidak Ditemukan', layout: false });
  }
  if (data.status === 403) {
    return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
  }

  return res.render('pertemuan/views/detail', {
    title: `Pertemuan Ke-${data.pertemuan.pertemuan_ke} - ${data.pertemuan.nama_kelompok}`,
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function updateStatus(req, res) {
  const result = await pertemuanService.changePertemuanStatus(
    req.params.id,
    req.body.status_pertemuan,
    req.session.user,
    req.userPermissions
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect(`/pertemuan/${req.params.id}`);
  }

  auditService.recordAudit(req, {
    aksi: 'UPDATE_STATUS_PERTEMUAN',
    modul: 'pertemuan',
    recordId: req.params.id,
    dataBaru: { status_pertemuan: result.statusBaru }
  });

  req.session.flash = {
    type: 'success',
    message: `Status pertemuan diperbarui menjadi ${result.statusBaru.toUpperCase()}.`
  };
  return res.redirect(`/pertemuan/${req.params.id}`);
}

async function saveAbsensiAjax(req, res) {
  const result = await pertemuanService.recordAjaxAttendance(
    req.params.id,
    req.body,
    req.session.user,
    req.userPermissions
  );

  return res.status(result.status).json(result);
}

module.exports = {
  index,
  store,
  detail,
  updateStatus,
  saveAbsensiAjax
};