const rateLimit = require('express-rate-limit');

const generalLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 150,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Terlalu banyak permintaan. Silakan tunggu 1 menit.'
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    req.session.flash = {
      type: 'error',
      message: 'Terlalu banyak percobaan login gagal. Silakan coba kembali setelah 15 menit.'
    };
    return res.redirect('/auth/login');
  }
});

module.exports = {
  generalLimiter,
  loginLimiter
};