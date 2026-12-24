const { pool } = require('../config/database');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ubah format nomor HP Indonesia (08xx, +628xx, 8xx, spasi/strip) ke 628xx
 */
function normalizePhone(rawPhone) {
  if (!rawPhone) return null;
  let digits = String(rawPhone).replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }

  // Validasi panjang wajar nomor WA Indonesia
  if (!digits.startsWith('62') || digits.length < 10 || digits.length > 16) {
    return null;
  }

  return digits;
}

/**
 * Masukkan pesan ke antrean wa_notification_logs (tidak memblokir request utama)
 */
async function enqueueMessage({
  userId,
  noHp,
  kategori = 'umum',
  pesan,
  scheduledAt = null,
}) {
  const normalized = normalizePhone(noHp);
  if (!normalized || !pesan) {
    await pool.query(
      `INSERT INTO wa_notification_logs
         (user_id, no_hp, kategori, pesan, status, error_message, scheduled_at)
       VALUES (?, ?, ?, ?, 'skipped', ?, COALESCE(?, NOW()))`,
      [
        userId,
        noHp ? String(noHp).slice(0, 25) : '-',
        kategori,
        pesan || '',
        !normalized ? 'Nomor WA kosong atau format tidak valid' : 'Isi pesan kosong',
        scheduledAt,
      ]
    );
    return { queued: false, reason: 'invalid_phone_or_message' };
  }

  const [result] = await pool.query(
    `INSERT INTO wa_notification_logs
       (user_id, no_hp, kategori, pesan, status, scheduled_at)
     VALUES (?, ?, ?, ?, 'pending', COALESCE(?, NOW()))`,
    [userId, normalized, kategori, pesan, scheduledAt]
  );

  return { queued: true, logId: result.insertId, target: normalized };
}

/**
 * Kirim satu pesan via provider aktif di .env
 */
async function sendViaProvider({ to, message }) {
  const enabled = process.env.WA_ENABLED === 'true';
  const provider = (process.env.WA_PROVIDER || 'mock').toLowerCase();

  if (!enabled || provider === 'mock') {
    console.log(`[WA MOCK -> ${to}]\n${message}\n---`);
    return { ok: true, mode: 'mock' };
  }

  if (provider === 'http') {
    const apiUrl = process.env.WA_API_URL;
    const apiToken = process.env.WA_API_TOKEN;
    if (!apiUrl || !apiToken) {
      throw new Error('WA_API_URL atau WA_API_TOKEN belum diisi di .env');
    }

    // Sesuaikan header Authorization & key body (target/message) dengan dokumentasi provider pilihan Anda
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: apiToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        target: to,
        message,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}: ${errText.slice(0, 180)}`);
    }

    return { ok: true, mode: 'http' };
  }

  throw new Error(`WA_PROVIDER "${provider}" belum didukung.`);
}

let isProcessing = false;

/**
 * Proses antrean pesan pending dengan jeda aman (anti-spam)
 */
async function processQueue() {
  if (isProcessing) return;
  isProcessing = true;

  const batchLimit = Number(process.env.WA_BATCH_LIMIT) || 10;
  const delayMs = Number(process.env.WA_SEND_DELAY_MS) || 2500;

  try {
    const [rows] = await pool.query(
      `SELECT id, no_hp, pesan, attempts
       FROM wa_notification_logs
       WHERE status = 'pending'
         AND attempts < 3
         AND (scheduled_at IS NULL OR scheduled_at <= NOW())
       ORDER BY id ASC
       LIMIT ?`,
      [batchLimit]
    );

    for (let i = 0; i < rows.length; i += 1) {
      const item = rows[i];
      try {
        await sendViaProvider({ to: item.no_hp, message: item.pesan });
        await pool.query(
          `UPDATE wa_notification_logs
           SET status = 'sent', attempts = attempts + 1, sent_at = NOW(), error_message = NULL
           WHERE id = ?`,
          [item.id]
        );
      } catch (err) {
        const nextAttempts = item.attempts + 1;
        const nextStatus = nextAttempts >= 3 ? 'failed' : 'pending';
        await pool.query(
          `UPDATE wa_notification_logs
           SET status = ?, attempts = ?, error_message = ?
           WHERE id = ?`,
          [nextStatus, nextAttempts, String(err.message).slice(0, 250), item.id]
        );
      }

      if (i < rows.length - 1 && delayMs > 0) {
        await sleep(delayMs);
      }
    }
  } finally {
    isProcessing = false;
  }
}

/**
 * Template pesan siap pakai untuk modul SIM-AAI UNAND
 */
const templates = {
  yaumiReminder: ({ nama, tanggalLabel }) =>
    `Assalamu'alaikum ${nama},\n\nPengingat *Amalan Yaumi* SIM-AAI UNAND untuk tanggal ${tanggalLabel}. Jangan lupa catat amalan hari ini melalui portal SIM-AAI.\n\nJazakallahu khairan.`,

  pertemuanBaru: ({ nama, judul, tanggal, lokasi }) =>
    `Assalamu'alaikum ${nama},\n\nJadwal *Pertemuan Asistensi* telah diperbarui:\n• Agenda: ${judul}\n• Waktu: ${tanggal}\n• Lokasi/Link: ${lokasi}\n\nSilakan cek detailnya di SIM-AAI UNAND.`,

  eventBaru: ({ nama, judul, tanggal, lokasi }) =>
    `Assalamu'alaikum ${nama},\n\nAda *Event AAI UNAND* terbaru:\n• Kegiatan: ${judul}\n• Waktu: ${tanggal}\n• Tempat: ${lokasi}\n\nSegera konfirmasi kehadiran melalui portal SIM-AAI.`,
};

module.exports = {
  normalizePhone,
  enqueueMessage,
  sendViaProvider,
  processQueue,
  templates,
};