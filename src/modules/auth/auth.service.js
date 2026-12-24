let bcrypt;
try {
  bcrypt = require('bcryptjs');
} catch (e) {
  bcrypt = require('bcrypt');
}

const { pool, withTransaction } = require('../../core/config/database');
const akademikService = require('../akademik/akademik.service');
const pesertaRepository = require('../peserta/peserta.repository');
const notifService = require('../notifikasi/notif.service');

function normalizeWhatsApp(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
}

async function authenticateUser(usernameInput, passwordInput, meta = {}) {
  const username = String(usernameInput || '').trim();
  const password = String(passwordInput || '');

  if (!username || !password) {
    return { success: false, message: 'NIM/NIP/Username dan kata sandi wajib diisi.' };
  }

  const [rows] = await pool.query(
    `SELECT
       u.id,
       u.role_id,
       u.fakultas_id,
       u.pembina_id,
       u.username,
       u.email,
       u.password_hash,
       u.is_active,
       u.must_change_password,
       r.kode_role,
       r.nama_role,
       COALESCE(mp.nama_lengkap, m.nama_lengkap, u.username) AS display_name,
       mp.id AS peserta_id,
       m.id AS mentor_id,
       COALESCE(u.fakultas_id, ps_mhs.fakultas_id, ps_mtr.fakultas_id) AS resolved_fakultas_id,
       pp.id AS pendaftaran_id,
       COALESCE(pp.kuesioner_selesai, 1) AS kuesioner_selesai
     FROM users u
     JOIN roles r ON u.role_id = r.id
     LEFT JOIN mahasiswa_peserta mp ON mp.user_id = u.id
     LEFT JOIN program_studi ps_mhs ON mp.prodi_id = ps_mhs.id
     LEFT JOIN mentor m ON m.user_id = u.id
     LEFT JOIN program_studi ps_mtr ON m.prodi_id = ps_mtr.id
     LEFT JOIN periode_akademik pa ON pa.status = 'aktif'
     LEFT JOIN pendaftaran_periode pp ON pp.peserta_id = mp.id AND pp.periode_id = pa.id
     WHERE u.username = ? OR u.email = ?
     LIMIT 1`,
    [username, username]
  );

  if (rows.length === 0) {
    return { success: false, message: 'NIM/NIP/Username atau kata sandi tidak sesuai.' };
  }

  const user = rows[0];

  if (user.is_active !== 1) {
    return {
      success: false,
      message: 'Akun Anda berstatus nonaktif. Silakan daftar ulang pada periode aktif atau hubungi Pengurus AAI.'
    };
  }

  const isPasswordMatch = await bcrypt.compare(password, user.password_hash);
  if (!isPasswordMatch) {
    return { success: false, message: 'NIM/NIP/Username atau kata sandi tidak sesuai.' };
  }

  await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  pool.query(
    `INSERT INTO activity_logs
      (user_id, username_snapshot, role_snapshot, aksi, modul, record_id, ip_address, user_agent)
     VALUES (?, ?, ?, 'LOGIN', 'auth', ?, ?, ?)`,
    [user.id, user.username, user.kode_role, String(user.id), meta.ip || null, meta.userAgent || null]
  ).catch((err) => console.error('[AUDIT_LOG_ERROR]', err.message));

  return {
    success: true,
    user: {
      id: user.id,
      role_id: user.role_id,
      fakultas_id: user.resolved_fakultas_id || null,
      pembina_id: user.pembina_id || null,
      kode_role: user.kode_role,
      nama_role: user.nama_role,
      username: user.username,
      email: user.email,
      display_name: user.display_name,
      peserta_id: user.peserta_id || null,
      mentor_id: user.mentor_id || null,
      pendaftaran_id: user.pendaftaran_id || null,
      kuesioner_selesai: Number(user.kuesioner_selesai),
      must_change_password: user.must_change_password
    }
  };
}

/**
 * Registrasi mandiri mahasiswa peserta menggunakan akun UNAND Student (@student.unand.ac.id)
 */
async function registerSelfPeserta(payload) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Pendaftaran saat ini ditutup karena belum ada periode akademik yang aktif.' };
  }

  const nim = String(payload.nim || '').trim().toUpperCase();
  const namaLengkap = String(payload.nama_lengkap || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const jenisKelamin = String(payload.jenis_kelamin || '').trim().toUpperCase();
  const prodiId = parseInt(payload.prodi_id, 10);
  const angkatan = parseInt(payload.angkatan, 10);
  const noWa = normalizeWhatsApp(payload.no_hp);
  const password = String(payload.password || '');
  const confirmPassword = String(payload.confirm_password || '');

  if (!/^[A-Z0-9]{6,20}$/.test(nim)) {
    return { success: false, message: 'Format NIM tidak valid (6-20 karakter alfanumerik).' };
  }
  if (namaLengkap.length < 3) {
    return { success: false, message: 'Nama lengkap minimal 3 karakter.' };
  }
  if (!/^[a-z0-9._-]+@student\.unand\.ac\.id$/.test(email)) {
    return {
      success: false,
      message: 'Wajib menggunakan email resmi mahasiswa Universitas Andalas (@student.unand.ac.id).'
    };
  }
  if (!['L', 'P'].includes(jenisKelamin)) {
    return { success: false, message: 'Pilih jenis kelamin (Ikhwan / Akhwat).' };
  }
  if (!prodiId || isNaN(angkatan)) {
    return { success: false, message: 'Program studi dan tahun angkatan wajib diisi.' };
  }
  if (!/^628[0-9]{8,13}$/.test(noWa)) {
    return {
      success: false,
      message: 'Nomor WhatsApp aktif wajib diisi dengan format yang valid (contoh: 081234567890).'
    };
  }
  if (password.length < 8) {
    return { success: false, message: 'Kata sandi minimal 8 karakter.' };
  }
  if (password !== confirmPassword) {
    return { success: false, message: 'Konfirmasi kata sandi tidak cocok.' };
  }

  const [[prodiRow]] = await pool.query(
    'SELECT id, fakultas_id FROM program_studi WHERE id = ? LIMIT 1',
    [prodiId]
  );
  if (!prodiRow) {
    return { success: false, message: 'Program studi tidak ditemukan.' };
  }

  // Cek apakah NIM sudah pernah memiliki profil mahasiswa_peserta (skenario mahasiswa mengulang)
  const [existingPesertaRows] = await pool.query(
    `SELECT mp.id AS peserta_id, u.id AS user_id, u.role_id, u.email, u.password_hash,
            r.kode_role, r.nama_role
     FROM mahasiswa_peserta mp
     JOIN users u ON mp.user_id = u.id
     JOIN roles r ON u.role_id = r.id
     WHERE mp.nim = ? LIMIT 1`,
    [nim]
  );

  if (existingPesertaRows.length > 0) {
    const existing = existingPesertaRows[0];

    const [alreadyReg] = await pool.query(
      'SELECT id FROM pendaftaran_periode WHERE peserta_id = ? AND periode_id = ? LIMIT 1',
      [existing.peserta_id, activePeriode.id]
    );
    if (alreadyReg.length > 0) {
      return {
        success: false,
        message: 'NIM Anda sudah terdaftar pada periode aktif ini. Silakan langsung masuk melalui halaman login.'
      };
    }

    const oldPassValid = await bcrypt.compare(password, existing.password_hash);
    if (!oldPassValid) {
      return {
        success: false,
        message: 'NIM sudah tercatat dari periode sebelumnya. Gunakan kata sandi akun lama Anda untuk mendaftar ulang periode ini.'
      };
    }

    const pendaftaranId = await withTransaction(async (conn) => {
      await conn.query('UPDATE users SET is_active = 1, fakultas_id = ? WHERE id = ?', [
        prodiRow.fakultas_id,
        existing.user_id
      ]);
      await conn.query(
        'UPDATE mahasiswa_peserta SET prodi_id = ?, no_hp = ? WHERE id = ?',
        [prodiId, noWa, existing.peserta_id]
      );
      const [regRes] = await conn.query(
        `INSERT INTO pendaftaran_periode (peserta_id, periode_id, status_verifikasi, status_kelulusan, kuesioner_selesai)
         VALUES (?, ?, 'pending', 'berjalan', 0)`,
        [existing.peserta_id, activePeriode.id]
      );
      return regRes.insertId;
    });

    const pengurusList = await pesertaRepository.getActivePengurusRecipients();
    await notifService.notifyUsers(pengurusList, {
      judul: 'Pendaftar Mengulang Baru',
      pesan: `${namaLengkap} (${nim}) mendaftar ulang AAI dan menunggu verifikasi.`,
      tipe: 'sistem',
      tautanUrl: '/peserta?status_verifikasi=pending'
    });

    return {
      success: true,
      pendaftaranId,
      nim,
      namaLengkap,
      isRetake: true,
      sessionUser: {
        id: existing.user_id,
        role_id: existing.role_id,
        fakultas_id: prodiRow.fakultas_id,
        pembina_id: null,
        kode_role: existing.kode_role,
        nama_role: existing.nama_role,
        username: nim,
        email: existing.email,
        display_name: namaLengkap,
        peserta_id: existing.peserta_id,
        mentor_id: null,
        pendaftaran_id: pendaftaranId,
        kuesioner_selesai: 0,
        must_change_password: 0
      }
    };
  }

  // Cek duplikasi username/email untuk mahasiswa baru
  const [dupUsers] = await pool.query(
    'SELECT username, email FROM users WHERE username = ? OR email = ? LIMIT 1',
    [nim, email]
  );
  if (dupUsers.length > 0) {
    const dup = dupUsers[0];
    return {
      success: false,
      message: dup.username === nim
        ? 'NIM sudah terdaftar pada akun lain.'
        : 'Email UNAND Student sudah terdaftar. Gunakan email lain.'
    };
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const created = await withTransaction(async (conn) => {
    const [[roleRow]] = await conn.query(
      "SELECT id, kode_role, nama_role FROM roles WHERE kode_role = 'peserta' LIMIT 1"
    );
    const [userRes] = await conn.query(
      `INSERT INTO users (role_id, fakultas_id, username, email, password_hash, is_active, must_change_password)
       VALUES (?, ?, ?, ?, ?, 1, 0)`,
      [roleRow.id, prodiRow.fakultas_id, nim, email, passwordHash]
    );
    const [pesertaRes] = await conn.query(
      `INSERT INTO mahasiswa_peserta (user_id, nim, nama_lengkap, jenis_kelamin, prodi_id, angkatan, no_hp)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userRes.insertId, nim, namaLengkap, jenisKelamin, prodiId, angkatan, noWa]
    );
    const [regRes] = await conn.query(
      `INSERT INTO pendaftaran_periode (peserta_id, periode_id, status_verifikasi, status_kelulusan, kuesioner_selesai)
       VALUES (?, ?, 'pending', 'berjalan', 0)`,
      [pesertaRes.insertId, activePeriode.id]
    );

    return {
      userId: userRes.insertId,
      roleId: roleRow.id,
      kodeRole: roleRow.kode_role,
      namaRole: roleRow.nama_role,
      pesertaId: pesertaRes.insertId,
      pendaftaranId: regRes.insertId
    };
  });

  const pengurusList = await pesertaRepository.getActivePengurusRecipients();
  await notifService.notifyUsers(pengurusList, {
    judul: 'Pendaftar Peserta Baru',
    pesan: `${namaLengkap} (${nim}) mendaftar dengan akun UNAND Student dan menunggu verifikasi.`,
    tipe: 'sistem',
    tautanUrl: '/peserta?status_verifikasi=pending'
  });

  return {
    success: true,
    pendaftaranId: created.pendaftaranId,
    nim,
    namaLengkap,
    isRetake: false,
    sessionUser: {
      id: created.userId,
      role_id: created.roleId,
      fakultas_id: prodiRow.fakultas_id,
      pembina_id: null,
      kode_role: created.kodeRole,
      nama_role: created.namaRole,
      username: nim,
      email,
      display_name: namaLengkap,
      peserta_id: created.pesertaId,
      mentor_id: null,
      pendaftaran_id: created.pendaftaranId,
      kuesioner_selesai: 0,
      must_change_password: 0
    }
  };
}

/**
 * Menyimpan jawaban 2 pertanyaan pemantik awal setelah akun peserta dibuat
 */
async function saveInitialKuesioner(pendaftaranId, payload) {
  const jawabanAgama = String(payload.jawaban_semua_agama || '').trim().toLowerCase();
  const jawabanJilbab = String(payload.jawaban_jilbab || '').trim().toLowerCase();
  const alasanJilbab = String(payload.alasan_jilbab || '').trim();

  if (!['benar', 'tidak'].includes(jawabanAgama)) {
    return { success: false, message: 'Pilih jawaban Benar atau Tidak pada pertanyaan pertama.' };
  }
  if (!['setuju', 'tidak_setuju'].includes(jawabanJilbab)) {
    return { success: false, message: 'Pilih jawaban Setuju atau Tidak Setuju pada pertanyaan kedua.' };
  }
  if (alasanJilbab.length < 10) {
    return { success: false, message: 'Tuliskan alasan Anda minimal 10 karakter pada pertanyaan kedua.' };
  }

  await pool.query(
    `UPDATE pendaftaran_periode
     SET kuesioner_selesai = 1,
         jawaban_semua_agama = ?,
         jawaban_jilbab = ?,
         alasan_jilbab = ?
     WHERE id = ?`,
    [jawabanAgama, jawabanJilbab, alasanJilbab, pendaftaranId]
  );

  return { success: true };
}

async function updateInitialPassword(userId, newPassword, confirmPassword) {
  if (!newPassword || newPassword.length < 8) {
    return { success: false, message: 'Kata sandi baru minimal terdiri dari 8 karakter.' };
  }
  if (newPassword !== confirmPassword) {
    return { success: false, message: 'Konfirmasi kata sandi tidak cocok.' };
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await pool.query(
    'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?',
    [passwordHash, userId]
  );

  return { success: true };
}

async function logUserLogout(user, meta = {}) {
  if (!user) return;
  await pool.query(
    `INSERT INTO activity_logs
      (user_id, username_snapshot, role_snapshot, aksi, modul, record_id, ip_address, user_agent)
     VALUES (?, ?, ?, 'LOGOUT', 'auth', ?, ?, ?)`,
    [user.id, user.username, user.kode_role, String(user.id), meta.ip || null, meta.userAgent || null]
  ).catch(() => {});
}

module.exports = {
  authenticateUser,
  registerSelfPeserta,
  saveInitialKuesioner,
  updateInitialPassword,
  logUserLogout
};