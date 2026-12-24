const { pool } = require('./database');

function normalizeIndoPhone(rawPhone) {
  if (!rawPhone) return null;
  let digits = String(rawPhone).replace(/[^0-9]/g, '');
  if (!digits) return null;

  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }

  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

async function logWaDelivery({ userId, phone, message, status, responseText }) {
  try {
    await pool.query(
      `INSERT INTO wa_gateway_logs (user_id, nomor_tujuan, pesan, status_kirim, respon_gateway)
       VALUES (?, ?, ?, ?, ?)`,
      [userId || null, phone || '-', message, status, String(responseText || '').slice(0, 250)]
    );
  } catch (err) {
    // Abaikan kegagalan pencatatan log agar tidak memutus proses utama
  }
}

function sendWhatsAppAsync({ userId = null, phone, message }) {
  const normalized = normalizeIndoPhone(phone);
  if (!normalized || !message) return;

  const isEnabled = String(process.env.WA_GATEWAY_ENABLED || 'false').toLowerCase() === 'true';
  const gatewayUrl = process.env.WA_GATEWAY_URL || '';
  const gatewayToken = process.env.WA_GATEWAY_TOKEN || '';

  setImmediate(async () => {
    if (!isEnabled || !gatewayUrl || !gatewayToken) {
      await logWaDelivery({
        userId,
        phone: normalized,
        message,
        status: 'skipped',
        responseText: 'WA Gateway nonaktif (set WA_GATEWAY_ENABLED=true di .env)'
      });
      return;
    }

    try {
      const response = await fetch(gatewayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: gatewayToken
        },
        body: JSON.stringify({
          target: normalized,
          phone: normalized,
          message
        })
      });

      const text = await response.text();
      await logWaDelivery({
        userId,
        phone: normalized,
        message,
        status: response.ok ? 'sent' : 'failed',
        responseText: text
      });
    } catch (err) {
      await logWaDelivery({
        userId,
        phone: normalized,
        message,
        status: 'failed',
        responseText: err.message
      });
    }
  });
}

module.exports = {
  normalizeIndoPhone,
  sendWhatsAppAsync
};