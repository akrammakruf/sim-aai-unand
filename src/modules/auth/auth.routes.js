const express = require('express');
const router = express.Router();
const authController = require('./auth.controller');
const { ensureAuth, redirectIfAuth } = require('../../core/middlewares/auth');
const { loginLimiter } = require('../../core/middlewares/rateLimiter');
const { asyncHandler } = require('../../core/middlewares/errorHandler');

router.get('/login', redirectIfAuth, authController.showLogin);
router.post('/login', redirectIfAuth, loginLimiter, asyncHandler(authController.login));

router.get('/register', redirectIfAuth, asyncHandler(authController.showRegister));
router.post('/register', redirectIfAuth, asyncHandler(authController.register));

router.get('/kuesioner-awal', ensureAuth, authController.showKuesionerAwal);
router.post('/kuesioner-awal', ensureAuth, asyncHandler(authController.submitKuesionerAwal));

router.get('/change-password', ensureAuth, authController.showChangePassword);
router.post('/change-password', ensureAuth, asyncHandler(authController.changePassword));

router.post('/logout', ensureAuth, asyncHandler(authController.logout));

module.exports = router;