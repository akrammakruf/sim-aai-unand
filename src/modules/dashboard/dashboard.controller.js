const dashboardRepo = require('./dashboard.repository');
const dashboardService = require('./dashboard.service');
const akademikService = require('../akademik/akademik.service');
const yaumiRepo = require('../yaumi/yaumi.repository');
const auditService = require('../audit-archive/audit.service');

function detectRoleMode(user, permissionsSet) {
  const perms = permissionsSet || new Set();
  const rawRole = String(user.kode_role || user.role_kode || user.role || '').toLowerCase();

  if (rawRole === 'pengurus' || rawRole === 'admin' || perms.has('rbac.manage')) {
    return 'pengurus';
  }
  if (rawRole === 'admin_fakultas') {
    return 'admin_fakultas';
  }
  if (rawRole === 'pembina' || rawRole === 'dosen' || (perms.has('dosen.view') && !perms.has('absensi.manage'))) {
    return 'pembina';
  }
  if (rawRole === 'mentor' || user.mentor_id || perms.has('absensi.manage')) {
    return 'mentor';
  }
  return 'peserta';
}

async function index(req, res) {
  const user = req.session.user;
  const activePeriode = await akademikService.getCachedActivePeriode();
  const roleMode = detectRoleMode(user, req.userPermissions);
  const homeContext = await dashboardService.getHomeContextData(user, req.userPermissions);

  if (!activePeriode) {
    return res.render('dashboard/views/index', {
      title: 'Beranda SIM-AAI UNAND',
      layout: '../shared-views/layouts/app',
      activePeriode: null,
      roleMode,
      stats: null,
      ...homeContext
    });
  }

  if (roleMode === 'pengurus' || roleMode === 'admin_fakultas' || roleMode === 'pembina') {
    const stats = await dashboardRepo.getAdminOrDosenDashboardStats({
      periodeId: activePeriode.id,
      fakultasIdFilter: roleMode === 'admin_fakultas' ? (user.fakultas_id || -1) : null,
      pembinaUserIdFilter: roleMode === 'pembina' ? user.id : null
    });

    return res.render('dashboard/views/index', {
      title: 'Beranda & Monitoring Asistensi PAI',
      layout: '../shared-views/layouts/app',
      activePeriode,
      roleMode,
      stats,
      ...homeContext
    });
  }

  if (roleMode === 'mentor') {
    const m = await yaumiRepo.findMentorByUserId(user.id);
    const stats = await dashboardRepo.getMentorDashboardStats({
      periodeId: activePeriode.id,
      mentorId: m ? m.id : (user.mentor_id || -1)
    });

    return res.render('dashboard/views/index', {
      title: 'Beranda Asisten Halaqah',
      layout: '../shared-views/layouts/app',
      activePeriode,
      roleMode: 'mentor',
      stats,
      ...homeContext
    });
  }

  const stats = await dashboardRepo.getPesertaDashboardStats({
    periodeId: activePeriode.id,
    userId: user.id
  });

  return res.render('dashboard/views/index', {
    title: 'Beranda Peserta Asistensi',
    layout: '../shared-views/layouts/app',
    activePeriode,
    roleMode: 'peserta',
    stats,
    ...homeContext
  });
}

async function storeEvent(req, res) {
  const result = await dashboardService.publishNewEvent(req.session.user, req.body, req.file);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dashboard');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_AAI_EVENT',
    modul: 'dashboard',
    recordId: result.eventId,
    dataBaru: { judul: result.judul, gambar_url: result.gambarUrl }
  });

  req.session.flash = {
    type: 'success',
    message: `Event "${result.judul}" berhasil dipublikasikan di Beranda.`
  };
  return res.redirect('/dashboard');
}

async function remindEvent(req, res) {
  const result = await dashboardService.triggerEventReminder(req.params.id, req.session.user);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dashboard');
  }

  auditService.recordAudit(req, {
    aksi: 'SEND_EVENT_REMINDER_WA',
    modul: 'dashboard',
    recordId: req.params.id,
    dataBaru: { judul: result.judul, penerima: result.totalRecipients }
  });

  req.session.flash = {
    type: 'success',
    message: `Reminder event "${result.judul}" berhasil dikirim ke ${result.totalRecipients} akun (Notifikasi & WhatsApp Gateway).`
  };
  return res.redirect('/dashboard');
}

async function deleteEvent(req, res) {
  const result = await dashboardService.removeEvent(req.params.id, req.session.user);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dashboard');
  }

  req.session.flash = { type: 'success', message: `Event "${result.judul}" telah dihapus.` };
  return res.redirect('/dashboard');
}

async function storeSponsor(req, res) {
  const result = await dashboardService.addSponsor(req.body);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dashboard');
  }

  auditService.recordAudit(req, {
    aksi: 'CREATE_SPONSOR',
    modul: 'dashboard',
    recordId: result.id,
    dataBaru: { nama_sponsor: result.namaSponsor }
  });

  req.session.flash = { type: 'success', message: `Mitra sponsor "${result.namaSponsor}" berhasil ditambahkan.` };
  return res.redirect('/dashboard');
}

async function toggleSponsor(req, res) {
  const result = await dashboardService.toggleSponsor(req.params.id);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dashboard');
  }
  req.session.flash = { type: 'success', message: 'Status tampil sponsor berhasil diperbarui.' };
  return res.redirect('/dashboard');
}

async function deleteSponsor(req, res) {
  const result = await dashboardService.removeSponsor(req.params.id);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/dashboard');
  }
  req.session.flash = { type: 'success', message: 'Data sponsor berhasil dihapus.' };
  return res.redirect('/dashboard');
}

module.exports = {
  index,
  storeEvent,
  remindEvent,
  deleteEvent,
  storeSponsor,
  toggleSponsor,
  deleteSponsor
};