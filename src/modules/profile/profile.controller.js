const path = require('path');
const fs = require('fs');
const { pool } = require('../../core/config/database');

// Naik 3 tingkat dari src/modules/profile/ ke root project -> public
const PUBLIC_ROOT = path.join(__dirname, '..', '..', '..', 'public');
const PROFILE_UPLOAD_DIR = path.join(PUBLIC_ROOT, 'uploads', 'profiles');

function deleteFileSafely(publicUrlOrPath, isAbsolutePath = false) {
  if (!publicUrlOrPath) return;

  try {
    const targetPath = isAbsolutePath
      ? path.resolve(publicUrlOrPath)
      : path.resolve(path.join(PUBLIC_ROOT, publicUrlOrPath.replace(/^\/+/, '')));

    // Cegah penghapusan file di luar folder public/uploads/profiles
    if (
      targetPath.startsWith(path.resolve(PROFILE_UPLOAD_DIR) + path.sep) &&
      fs.existsSync(targetPath)
    ) {
      fs.unlinkSync(targetPath);
    }
  } catch (err) {
    console.error('Gagal menghapus file foto lama:', err.message);
  }
}

function redirectWithFlash(req, res, type, message) {
  req.session.profileFlash = { type, message };
  req.session.save(() => {
    res.redirect('/profile');
  });
}

exports.renderProfilePage = async (req, res) => {
  try {
    const userId = req.session.user.id;
    const [rows] = await pool.query(
      `SELECT id, username, email, no_hp, role_id, foto_url
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [userId]
    );

    if (!rows.length) {
      return res.redirect('/auth/login');
    }

    const userRow = rows[0];
    const profileUser = {
      ...userRow,
      // Ambil nama & peran dari session karena tabel users tidak punya kolom nama & role
      nama: req.session.user.nama || userRow.username,
      role:
        req.session.user.role ||
        req.session.user.role_name ||
        req.session.user.kode_role ||
        userRow.role_id,
    };

    const flash = req.session.profileFlash || null;
    delete req.session.profileFlash;

    return res.render(path.join(__dirname, 'views', 'index.ejs'), {
      title: 'Profil Saya',
      profileUser,
      flash,
      layout: false,
    });
  } catch (err) {
    console.error('Error renderProfilePage:', err);
    return res.status(500).send('Terjadi kesalahan saat memuat halaman profil.');
  }
};

exports.updateProfile = async (req, res) => {
  const userId = req.session.user.id;

  // Jika multer menolak file (terlalu besar / format salah)
  if (req.uploadError) {
    return redirectWithFlash(req, res, 'error', req.uploadError);
  }

  try {
    const email = (req.body.email || '').trim().toLowerCase();
    const noHpRaw = (req.body.no_hp || '').trim();
    const no_hp = noHpRaw === '' ? null : noHpRaw;
    const removeFoto = req.body.remove_foto === '1';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      if (req.file) deleteFileSafely(req.file.path, true);
      return redirectWithFlash(req, res, 'error', 'Format email tidak valid.');
    }

    if (no_hp && no_hp.length > 25) {
      if (req.file) deleteFileSafely(req.file.path, true);
      return redirectWithFlash(req, res, 'error', 'Nomor HP maksimal 25 karakter.');
    }

    // Ambil data lama untuk pengecekan & hapus foto lama
    const [existingRows] = await pool.query(
      'SELECT id, foto_url FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    if (!existingRows.length) {
      if (req.file) deleteFileSafely(req.file.path, true);
      return res.redirect('/auth/login');
    }
    const oldFotoUrl = existingRows[0].foto_url;

    // Pastikan email belum dipakai akun lain
    const [duplicateEmail] = await pool.query(
      'SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1',
      [email, userId]
    );
    if (duplicateEmail.length > 0) {
      if (req.file) deleteFileSafely(req.file.path, true);
      return redirectWithFlash(req, res, 'error', 'Email tersebut sudah digunakan pengguna lain.');
    }

    let newFotoUrl = oldFotoUrl;

    if (req.file) {
      newFotoUrl = `/uploads/profiles/${req.file.filename}`;
    } else if (removeFoto) {
      newFotoUrl = null;
    }

    await pool.query(
      `UPDATE users
       SET email = ?, no_hp = ?, foto_url = ?
       WHERE id = ?`,
      [email, no_hp, newFotoUrl, userId]
    );

    // Hapus file foto lama dari server jika diganti foto baru atau dihapus
    if (oldFotoUrl && oldFotoUrl !== newFotoUrl) {
      deleteFileSafely(oldFotoUrl, false);
    }

    // Sinkronkan session agar topbar langsung terbarui
    req.session.user = {
      ...req.session.user,
      email,
      no_hp,
      foto_url: newFotoUrl,
    };

    return redirectWithFlash(req, res, 'success', 'Profil berhasil diperbarui.');
  } catch (err) {
    if (req.file) deleteFileSafely(req.file.path, true);
    console.error('Error updateProfile:', err);
    return redirectWithFlash(req, res, 'error', 'Terjadi kesalahan saat menyimpan profil.');
  }
};