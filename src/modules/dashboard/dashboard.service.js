const path = require('path');
const fs = require('fs');
const dashboardRepo = require('./dashboard.repository');
const akademikService = require('../akademik/akademik.service');
const notifService = require('../notifikasi/notif.service');
const { buildAccessScope } = require('../../core/middlewares/rbac');

const basePublicDir = fs.existsSync(path.join(process.cwd(), 'src', 'public'))
  ? path.join(process.cwd(), 'src', 'public')
  : path.join(process.cwd(), 'public');

function deleteUploadedFileSafe(publicUrlPath, folderName) {
  if (!publicUrlPath || !String(publicUrlPath).startsWith(`/uploads/${folderName}/`)) return;
  const safeFilename = path.basename(publicUrlPath);
  const fullPath = path.join(basePublicDir, 'uploads', folderName, safeFilename);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => {});
  }
}

async function getActivePeriode() {
  return akademikService.getCachedActivePeriode();
}

async function getHomeContextData(user, permissionsSet) {
  const scope = buildAccessScope(user);
  const canManageEvent = permissionsSet.has('event.manage') || scope.isUnivAdmin || scope.isFakultasAdmin;
  const canManageSponsor = permissionsSet.has('sponsor.manage') || scope.isUnivAdmin;
  const [events, sponsors, fakultasList] = await Promise.all([
    dashboardRepo.getDashboardEvents({
      fakultasId: scope.fakultasId,
      isManager: canManageEvent
    }),
    dashboardRepo.getAllSponsors(canManageSponsor),
    canManageEvent ? dashboardRepo.getAllFakultasSimple() : Promise.resolve([])
  ]);

  const reminderEvents = events.filter(
    (e) => e.status_publikasi === 'published' && Number(e.jam_menuju_event) >= -6 && Number(e.jam_menuju_event) <= 168
  );

  return {
    scope,
    canManageEvent,
    canManageSponsor,
    events,
    reminderEvents,
    sponsors,
    fakultasList
  };
}

async function publishNewEvent(user, payload, uploadedFile = null) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const scope = buildAccessScope(user);

  const judul = String(payload.judul || '').trim();
  const tanggalMulai = String(payload.tanggal_mulai || '').trim();
  const gambarUrl = uploadedFile ? `/uploads/events/${uploadedFile.filename}` : null;

  if (judul.length < 4 || !tanggalMulai) {
    deleteUploadedFileSafe(gambarUrl, 'events');
    return { success: false, message: 'Judul event (minimal 4 karakter) dan waktu mulai wajib diisi.' };
  }

  let fakultasId = payload.fakultas_id ? parseInt(payload.fakultas_id, 10) : null;
  if (scope.isFakultasAdmin) {
    if (!scope.fakultasId) {
      deleteUploadedFileSafe(gambarUrl, 'events');
      return { success: false, message: 'Akun Admin Fakultas Anda belum terikat pada fakultas manapun.' };
    }
    fakultasId = scope.fakultasId;
  }

  const eventId = await dashboardRepo.createEvent({
    periodeId: activePeriode ? activePeriode.id : null,
    fakultasId,
    judul,
    deskripsi: String(payload.deskripsi || '').trim(),
    gambarUrl,
    kategori: payload.kategori || 'kajian_akbar',
    lokasi: String(payload.lokasi || '').trim(),
    tanggalMulai,
    tanggalSelesai: String(payload.tanggal_selesai || '').trim() || null,
    tautanPendaftaran: String(payload.tautan_pendaftaran || '').trim() || null,
    targetRole: payload.target_role || 'semua',
    createdBy: user.id
  });

  return { success: true, eventId, judul, gambarUrl };
}

async function triggerEventReminder(eventId, user) {
  const eventRow = await dashboardRepo.getEventById(eventId);
  if (!eventRow) {
    return { success: false, message: 'Event tidak ditemukan.' };
  }

  const scope = buildAccessScope(user);
  if (scope.isFakultasAdmin && Number(eventRow.fakultas_id) !== Number(scope.fakultasId)) {
    return { success: false, message: 'Anda hanya dapat mengirim reminder untuk event fakultas Anda.' };
  }

  const activePeriode = await akademikService.getCachedActivePeriode();
  const recipients = await dashboardRepo.getEventRecipients(eventRow, activePeriode ? activePeriode.id : null);

  const tglText = new Date(eventRow.tanggal_mulai).toLocaleString('id-ID', {
    dateStyle: 'full',
    timeStyle: 'short'
  });

  await notifService.notifyUsers(recipients, {
    judul: `Reminder Event: ${eventRow.judul}`,
    pesan: `Jangan lewatkan agenda "${eventRow.judul}" pada ${tglText} di ${eventRow.lokasi || 'Kampus Unand'}.`,
    tipe: 'event',
    tautanUrl: '/dashboard',
    sendEmail: false,
    sendWhatsApp: true
  });

  await dashboardRepo.markEventReminderSent(eventRow.id);

  return {
    success: true,
    judul: eventRow.judul,
    totalRecipients: recipients.length
  };
}

async function removeEvent(eventId, user) {
  const eventRow = await dashboardRepo.getEventById(eventId);
  if (!eventRow) {
    return { success: false, message: 'Event tidak ditemukan.' };
  }

  const scope = buildAccessScope(user);
  if (scope.isFakultasAdmin && Number(eventRow.fakultas_id) !== Number(scope.fakultasId)) {
    return { success: false, message: 'Akses ditolak: Event milik lingkup lain.' };
  }

  await dashboardRepo.deleteEventById(eventId);
  deleteUploadedFileSafe(eventRow.gambar_url, 'events');
  return { success: true, judul: eventRow.judul };
}

async function addSponsor(payload) {
  const namaSponsor = String(payload.nama_sponsor || '').trim();
  if (namaSponsor.length < 2) {
    return { success: false, message: 'Nama sponsor/mitra wajib diisi.' };
  }

  const id = await dashboardRepo.createSponsor({
    namaSponsor,
    tingkat: payload.tingkat || 'pendukung',
    logoUrl: String(payload.logo_url || '').trim(),
    websiteUrl: String(payload.website_url || '').trim(),
    deskripsiSingkat: String(payload.deskripsi_singkat || '').trim(),
    urutan: parseInt(payload.urutan, 10) || 1
  });

  return { success: true, id, namaSponsor };
}

async function toggleSponsor(sponsorId) {
  const ok = await dashboardRepo.toggleSponsorStatus(sponsorId);
  if (!ok) return { success: false, message: 'Data sponsor tidak ditemukan.' };
  return { success: true };
}

async function removeSponsor(sponsorId) {
  const ok = await dashboardRepo.deleteSponsorById(sponsorId);
  if (!ok) return { success: false, message: 'Data sponsor tidak ditemukan.' };
  return { success: true };
}

module.exports = {
  getActivePeriode,
  getHomeContextData,
  publishNewEvent,
  triggerEventReminder,
  removeEvent,
  addSponsor,
  toggleSponsor,
  removeSponsor
};