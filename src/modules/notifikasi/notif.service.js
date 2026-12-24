const notifRepository = require('./notif.repository');
const { sendMailAsync } = require('../../core/config/mailer');
const { sendWhatsAppAsync } = require('../../core/config/whatsapp');

async function notifyUsers(
  recipients,
  { judul, pesan, tipe = 'sistem', tautanUrl = null, sendEmail = false, sendWhatsApp = false }
) {
  if (!Array.isArray(recipients) || recipients.length === 0) return;

  const uniqueMap = new Map();
  recipients.forEach((r) => {
    if (r && r.userId) uniqueMap.set(r.userId, r);
  });

  const uniqueRecipients = Array.from(uniqueMap.values());
  await notifRepository.createBulkNotifications(
    uniqueRecipients.map((r) => ({
      userId: r.userId,
      judul,
      pesan,
      tipe,
      tautanUrl
    }))
  );

  uniqueRecipients.forEach((r) => {
    if (sendEmail && r.email) {
      sendMailAsync({
        to: r.email,
        subject: `[SIM-AAI Unand] ${judul}`,
        html: `<p>Assalamu'alaikum,</p><p>${pesan}</p><p>Silakan masuk ke sistem SIM-AAI Universitas Andalas untuk melihat rincian.</p>`
      });
    }

    if (sendWhatsApp && r.no_hp) {
      sendWhatsAppAsync({
        userId: r.userId,
        phone: r.no_hp,
        message: `*Assalamu'alaikum warahmatullahi wabarakatuh*\n\n*[SIM-AAI UNAND] ${judul}*\n${pesan}\n\n_Pesan otomatis Sistem Informasi Asistensi Agama Islam Universitas Andalas._`
      });
    }
  });
}

async function fetchNavbarNotifications(userId) {
  return notifRepository.getUserNotifications(userId, 10);
}

async function readSingle(notifId, userId) {
  await notifRepository.markAsRead(notifId, userId);
}

async function readAll(userId) {
  await notifRepository.markAllAsRead(userId);
}

module.exports = {
  notifyUsers,
  fetchNavbarNotifications,
  readSingle,
  readAll
};