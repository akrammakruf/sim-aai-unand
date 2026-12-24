const express = require('express');
const router = express.Router();

const profileRoutes = require('./modules/profile/profile.routes'); 
const authRoutes = require('./modules/auth/auth.routes');
const dashboardRoutes = require('./modules/dashboard/dashboard.routes');
const dosenRoutes = require('./modules/dosen/dosen.routes');
const akademikRoutes = require('./modules/akademik/akademik.routes');
const pesertaRoutes = require('./modules/peserta/peserta.routes');
const mentorRoutes = require('./modules/mentor/mentor.routes');
const kelompokRoutes = require('./modules/kelompok/kelompok.routes');
const pertemuanRoutes = require('./modules/pertemuan/pertemuan.routes');
const laporanRoutes = require('./modules/laporan/laporan.routes');
const rekapitulasiRoutes = require('./modules/rekapitulasi/rekapitulasi.routes');
const auditRoutes = require('./modules/audit-archive/audit.routes');
const rbacRoutes = require('./modules/rbac/rbac.routes');
const notifRoutes = require('./modules/notifikasi/notif.routes');
const yaumiRoutes = require('./modules/yaumi/yaumi.routes');

router.get('/', (req, res) => {
  if (req.session && req.session.user) {
    return res.redirect('/dashboard');
  }
  return res.redirect('/auth/login');
});

router.use('/auth', authRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/akademik', akademikRoutes);
router.use('/peserta', pesertaRoutes);
router.use('/mentor', mentorRoutes);
router.use('/kelompok', kelompokRoutes);
router.use('/pertemuan', pertemuanRoutes);
router.use('/laporan', laporanRoutes);
router.use('/rekapitulasi', rekapitulasiRoutes);
router.use('/audit', auditRoutes);
router.use('/rbac', rbacRoutes);
router.use('/dosen', dosenRoutes);
router.use('/yaumi', yaumiRoutes);
router.use('/api/notifications', notifRoutes);
router.use('/profile', profileRoutes);

module.exports = router;