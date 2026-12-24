function ensureAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    const isAjax =
      req.xhr ||
      (req.headers.accept && req.headers.accept.includes('application/json'));

    if (isAjax) {
      return res.status(401).json({
        success: false,
        message: 'Sesi Anda telah berakhir. Silakan login kembali.'
      });
    }

    req.session.flash = {
      type: 'warning',
      message: 'Silakan login terlebih dahulu untuk mengakses halaman tersebut.'
    };
    return res.redirect('/auth/login');
  }

  // 1. Wajib ganti password awal bagi akun hasil impor CSV / buatan admin
  if (
    req.session.user.must_change_password === 1 &&
    req.originalUrl !== '/auth/change-password' &&
    req.originalUrl !== '/auth/logout'
  ) {
    return res.redirect('/auth/change-password');
  }

  // 2. Wajib isi kuesioner pemantik awal ketika akun peserta berhasil dibuat
  if (
    req.session.user.kode_role === 'peserta' &&
    req.session.user.pendaftaran_id &&
    Number(req.session.user.kuesioner_selesai) === 0 &&
    req.originalUrl !== '/auth/kuesioner-awal' &&
    req.originalUrl !== '/auth/logout'
  ) {
    return res.redirect('/auth/kuesioner-awal');
  }

  return next();
}

function redirectIfAuth(req, res, next) {
  if (req.session && req.session.user) {
    return res.redirect('/dashboard');
  }
  return next();
}

module.exports = {
  ensureAuth,
  redirectIfAuth
};