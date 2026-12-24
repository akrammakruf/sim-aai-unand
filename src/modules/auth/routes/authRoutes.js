const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { uploadFotoProfil } = require('../../../middlewares/uploadProfileMiddleware');

router.get('/register', authController.getRegisterPage);
router.post('/register', uploadFotoProfil, authController.register);

module.exports = router;