const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const router = express.Router();
const dashboardController = require('./dashboard.controller');
const { ensureAuth } = require('../../core/middlewares/auth');
const { requirePermission } = require('../../core/middlewares/rbac');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

const basePublicDir = fs.existsSync(path.join(process.cwd(), 'src', 'public'))
  ? path.join(process.cwd(), 'src', 'public')
  : path.join(process.cwd(), 'public');

const eventUploadDir = path.join(basePublicDir, 'uploads', 'events');
fs.mkdirSync(eventUploadDir, { recursive: true });

// Multer Upload Poster Event (Maksimal 10 MB)
const uploadEventImage = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, eventUploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `event-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
    }
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedMimes.includes(file.mimetype)) {
      return cb(new Error('Format gambar tidak didukung. Gunakan JPG, PNG, WEBP, atau GIF.'));
    }
    return cb(null, true);
  }
}).single('gambar_event');

function handleEventImageUpload(req, res, next) {
  uploadEventImage(req, res, (err) => {
    if (!err) return next();
    const msg = err.code === 'LIMIT_FILE_SIZE'
      ? 'Ukuran gambar event melebihi batas maksimal 10 MB.'
      : (err.message || 'Gagal mengunggah gambar event.');
    req.session.flash = { type: 'error', message: msg };
    return res.redirect('/dashboard');
  });
}

function canManageEventMiddleware(req, res, next) {
  const perms = req.userPermissions || new Set();
  const role = req.session?.user?.kode_role;
  if (perms.has('event.manage') || role === 'pengurus' || role === 'admin_fakultas') {
    return next();
  }
  return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
}

function canManageSponsorMiddleware(req, res, next) {
  const perms = req.userPermissions || new Set();
  const role = req.session?.user?.kode_role;
  if (perms.has('sponsor.manage') || role === 'pengurus') {
    return next();
  }
  return res.status(403).render('errors/403', { title: 'Akses Ditolak', layout: false });
}

router.get('/', ensureAuth, requirePermission('dashboard.view'), asyncHandler(dashboardController.index));

// Pengelolaan Event & Reminder WhatsApp
router.post('/events', ensureAuth, canManageEventMiddleware, handleEventImageUpload, asyncHandler(dashboardController.storeEvent));
router.post('/events/:id/remind', ensureAuth, canManageEventMiddleware, asyncHandler(dashboardController.remindEvent));
router.post('/events/:id/delete', ensureAuth, canManageEventMiddleware, asyncHandler(dashboardController.deleteEvent));

// Pengelolaan Sponsorship
router.post('/sponsors', ensureAuth, canManageSponsorMiddleware, asyncHandler(dashboardController.storeSponsor));
router.post('/sponsors/:id/toggle', ensureAuth, canManageSponsorMiddleware, asyncHandler(dashboardController.toggleSponsor));
router.post('/sponsors/:id/delete', ensureAuth, canManageSponsorMiddleware, asyncHandler(dashboardController.deleteSponsor));

module.exports = router;