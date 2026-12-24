const laporanService = require('./laporan.service');
const auditService = require('../audit-archive/audit.service');

async function index(req, res) {
  const data = await laporanService.getLaporanIndexData(
    req.session.user,
    req.userPermissions,
    req.query
  );

  return res.render('laporan/views/index', {
    title: 'Laporan Kegiatan & Validasi',
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function store(req, res) {
  const result = await laporanService.submitLaporan(
    req.session.user,
    req.userPermissions,
    req.body
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/laporan');
  }

  auditService.recordAudit(req, {
    aksi: 'SUBMIT_LAPORAN_KEGIATAN',
    modul: 'laporan',
    recordId: result.laporanId,
    dataBaru: {
      kelompok: result.namaKelompok,
      pertemuan_ke: result.pertemuanKe,
      is_terlambat: result.isTerlambat
    }
  });

  req.session.flash = {
    type: 'success',
    message: `Laporan kegiatan Pertemuan Ke-${result.pertemuanKe} (${result.namaKelompok}) berhasil dikirim untuk divalidasi.`
  };
  return res.redirect(`/laporan/${result.laporanId}`);
}

async function detail(req, res) {
  const data = await laporanService.getLaporanDetailData(
    req.params.id,
    req.session.user,
    req.userPermissions
  );

  if (data.status === 404) {
    return res.status(404).render('errors/404', { title: 'Laporan Tidak Ditemukan', layout: false });
  }
  if (data.status === 403) {
    return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
  }

  return res.render('laporan/views/detail', {
    title: `Laporan Pertemuan Ke-${data.laporan.pertemuan_ke} - ${data.laporan.nama_kelompok}`,
    layout: '../shared-views/layouts/app',
    ...data
  });
}

async function validate(req, res) {
  const result = await laporanService.processValidation(
    req.params.id,
    req.body,
    req.session.user,
    req.userPermissions
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect(`/laporan/${req.params.id}`);
  }

  auditService.recordAudit(req, {
    aksi: 'VALIDATE_LAPORAN_KEGIATAN',
    modul: 'laporan',
    recordId: req.params.id,
    dataBaru: {
      kelompok: result.laporan.nama_kelompok,
      pertemuan_ke: result.laporan.pertemuan_ke,
      status_validasi: result.statusValidasi
    }
  });

  req.session.flash = {
    type: 'success',
    message: `Status laporan kegiatan berhasil ditetapkan menjadi ${result.statusValidasi.toUpperCase()}.`
  };
  return res.redirect(`/laporan/${req.params.id}`);
}

module.exports = {
  index,
  store,
  detail,
  validate
};