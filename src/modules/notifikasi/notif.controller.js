const notifService = require('./notif.service');

async function list(req, res) {
  const data = await notifService.fetchNavbarNotifications(req.session.user.id);
  return res.json({ success: true, ...data });
}

async function markRead(req, res) {
  await notifService.readSingle(req.params.id, req.session.user.id);
  return res.json({ success: true });
}

async function markAllRead(req, res) {
  await notifService.readAll(req.session.user.id);
  return res.json({ success: true });
}

module.exports = {
  list,
  markRead,
  markAllRead
};