const express = require('express');
const router = express.Router();

const { ensureAuth } = require('../../core/middlewares/auth');
const { handleUploadProfile } = require('../../core/middlewares/uploadProfileMiddleware');
const profileController = require('./profile.controller');

router.get('/', ensureAuth, profileController.renderProfilePage);
router.post('/', ensureAuth, handleUploadProfile, profileController.updateProfile);

module.exports = router;