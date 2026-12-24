const { pool } = require('../../core/config/database');

async function createBulkNotifications(items) {
  if (!Array.isArray(items) || items.length === 0) return;

  const values = items.map((item) => [
    item.userId,
    item.judul,
    item.pesan,
    item.tipe || 'sistem',
    item.tautanUrl || null
  ]);

  await pool.query(
    `INSERT INTO notifications (user_id, judul, pesan, tipe, tautan_url)
     VALUES ?`,
    [values]
  );
}

async function getUserNotifications(userId, limit = 10) {
  const [[{ unreadCount }]] = await pool.query(
    'SELECT COUNT(*) AS unreadCount FROM notifications WHERE user_id = ? AND is_read = 0',
    [userId]
  );

  const [items] = await pool.query(
    `SELECT id, judul, pesan, tipe, tautan_url, is_read, created_at
     FROM notifications
     WHERE user_id = ?
     ORDER BY is_read ASC, id DESC
     LIMIT ?`,
    [userId, limit]
  );

  return { unreadCount: Number(unreadCount) || 0, items };
}

async function markAsRead(notifId, userId) {
  await pool.query(
    'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?',
    [notifId, userId]
  );
}

async function markAllAsRead(userId) {
  await pool.query(
    'UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0',
    [userId]
  );
}

module.exports = {
  createBulkNotifications,
  getUserNotifications,
  markAsRead,
  markAllAsRead
};