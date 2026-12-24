const authService = require('./auth.service');
const akademikService = require('../akademik/akademik.service');
const auditService = require('../audit-archive/audit.service');

function showLogin(req, res) {
  return res.render('auth/views/login', {
    title: 'Masuk ke Sistem',
    layout: '../shared-views/layouts/auth'
  });
}

async function showRegister(req, res) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const { fakultas, prodi } = await akademikService.getCachedFakultasProdi();

  return res.render('auth/views/register', {
    title: 'Registrasi Mahasiswa Peserta',
    layout: '../shared-views/layouts/auth',
    activePeriode,
    fakultas,
    prodi
  });
}

async function register(req, res, next) {
  const result = await authService.registerSelfPeserta(req.body);

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/auth/register');
  }

  auditService.recordAudit(req, {
    aksi: result.isRetake ? 'RE_REGISTER_PESERTA' : 'REGISTER_PESERTA',
    modul: 'peserta',
    recordId: result.pendaftaranId,
    dataBaru: { nim: result.nim, nama_lengkap: result.namaLengkap }
  });

  // Langsung masuk sesi peserta baru dan arahkan ke Kuesioner Pemantik Awal
  const currentCsrf = req.session.csrfToken;
  req.session.regenerate((err) => {
    if (err) return next(err);

    req.session.csrfToken = currentCsrf;
    req.session.user = result.sessionUser;
    req.session.flash = {
      type: 'success',
      message: 'Akun UNAND Student berhasil dibuat! Lengkapi 2 pertanyaan pemantik awal berikut untuk melanjutkan.'
    };
    return res.redirect('/auth/kuesioner-awal');
  });
}

function showKuesionerAwal(req, res) {
  if (
    req.session.user.kode_role !== 'peserta' ||
    !req.session.user.pendaftaran_id ||
    Number(req.session.user.kuesioner_selesai) === 1
  ) {
    return res.redirect('/dashboard');
  }

  return res.render('auth/views/kuesioner-awal', {
    title: 'Kuesioner Pemantik Awal Peserta',
    layout: '../shared-views/layouts/auth'
  });
}

async function submitKuesionerAwal(req, res) {
  const pendaftaranId = req.session.user.pendaftaran_id;
  if (!pendaftaranId) {
    return res.redirect('/dashboard');
  }

  const result = await authService.saveInitialKuesioner(pendaftaranId, req.body);
  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/auth/kuesioner-awal');
  }

  req.session.user.kuesioner_selesai = 1;

  auditService.recordAudit(req, {
    aksi: 'SUBMIT_KUESIONER_AWAL',
    modul: 'peserta',
    recordId: pendaftaranId,
    dataBaru: {
      jawaban_semua_agama: req.body.jawaban_semua_agama,
      jawaban_jilbab: req.body.jawaban_jilbab
    }
  });

  req.session.flash = {
    type: 'success',
    message: 'Terima kasih! Jawaban pemantik awal berhasil disimpan. Akun Anda kini menunggu verifikasi dan pengelompokan.'
  };
  return res.redirect('/dashboard');
}

async function login(req, res, next) {
  const { username, password } = req.body;
  const result = await authService.authenticateUser(username, password, {
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/auth/login');
  }

  const currentCsrf = req.session.csrfToken;
  req.session.regenerate((err) => {
    if (err) return next(err);

    req.session.csrfToken = currentCsrf;
    req.session.user = result.user;

    if (result.user.must_change_password === 1) {
      req.session.flash = {
        type: 'warning',
        message: 'Demi keamanan akun, silakan perbarui kata sandi bawaan Anda terlebih dahulu.'
      };
      return res.redirect('/auth/change-password');
    }

    if (
      result.user.kode_role === 'peserta' &&
      result.user.pendaftaran_id &&
      Number(result.user.kuesioner_selesai) === 0
    ) {
      return res.redirect('/auth/kuesioner-awal');
    }

    req.session.flash = {
      type: 'success',
      message: `Selamat datang kembali, ${result.user.display_name}!`
    };
    return res.redirect('/dashboard');
  });
}

function showChangePassword(req, res) {
  return res.render('auth/views/change-password', {
    title: 'Perbarui Kata Sandi',
    layout: '../shared-views/layouts/auth'
  });
}

async function changePassword(req, res) {
  const { new_password, confirm_password } = req.body;
  const result = await authService.updateInitialPassword(
    req.session.user.id,
    new_password,
    confirm_password
  );

  if (!result.success) {
    req.session.flash = { type: 'error', message: result.message };
    return res.redirect('/auth/change-password');
  }

  req.session.user.must_change_password = 0;
  req.session.flash = {
    type: 'success',
    message: 'Kata sandi berhasil diperbarui.'
  };
  return res.redirect('/dashboard');
}

async function logout(req, res) {
  const user = req.session.user;
  await authService.logUserLogout(user, {
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });

  req.session.destroy(() => {
    res.clearCookie('aai_unand_sid');
    return res.redirect('/auth/login');
  });
}

module.exports = {
  showLogin,
  showRegister,
  register,
  showKuesionerAwal,
  submitKuesionerAwal,
  login,
  showChangePassword,
  changePassword,
  logout
};