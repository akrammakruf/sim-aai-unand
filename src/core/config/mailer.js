const nodemailer = require('nodemailer');

let transporter = null;

if (process.env.SMTP_ENABLED === 'true') {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
}

/**
 * Pengiriman email secara non-blocking agar tidak menghambat respons HTTP pengguna
 */
function sendMailAsync({ to, subject, html }) {
  if (!transporter || !to) return;

  transporter
    .sendMail({
      from: process.env.SMTP_FROM || '"AAI Universitas Andalas" <no-reply@unand.ac.id>',
      to,
      subject,
      html
    })
    .catch((err) => {
      console.error(`[MAILER_ERROR] Gagal mengirim email ke ${to}:`, err.message);
    });
}

module.exports = {
  sendMailAsync
};