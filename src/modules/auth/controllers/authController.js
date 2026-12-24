const fs = require('fs');
const bcrypt = require('bcryptjs');
const db = require('../../../config/db'); // sesuaikan path koneksi database Anda

exports.register = async (req, res) => {
  try {
    // 1. Validasi wajib foto profil di sisi server
    if (!req.file) {
      if (req.flash) req.flash('error', 'Foto profil wajib diunggah (maksimal 5 MB).');
      return res.redirect('/register');
    }

    const fotoUrl = `/uploads/profiles/${req.file.filename}`;
    const { nama, username, email, no_hp, password, role } = req.body;

    if (!nama || !username || !password) {
      fs.unlinkSync(req.file.path);
      if (req.flash) req.flash('error', 'Data pendaftaran wajib dilengkapi.');
      return res.redirect('/register');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Sesuaikan nama kolom tabel users Anda jika berbeda
    await db.query(
      `INSERT INTO users (nama, username, email, no_hp, password_hash, role, foto_url)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        nama.trim(),
        username.trim(),
        email ? email.trim() : null,
        no_hp ? no_hp.trim() : null,
        passwordHash,
        role || 'peserta',
        fotoUrl
      ]
    );

    if (req.flash) req.flash('success', 'Pendaftaran berhasil. Silakan masuk menggunakan akun Anda.');
    return res.redirect('/login');
  } catch (error) {
    // Hapus file foto yang terlanjur tersimpan jika query database gagal
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    if (req.flash) req.flash('error', error.message || 'Gagal memproses pendaftaran.');
    return res.redirect('/register');
  }
};