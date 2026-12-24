try {
  require('dotenv').config();
} catch (_) {}

const { pool } = require('./src/core/config/database');
const wa = require('./src/core/services/whatsapp.service');

async function runTest() {
  try {
    console.log('1. Cek normalisasi nomor...');
    console.log('   0812-3456-7890    ->', wa.normalizePhone('0812-3456-7890'));
    console.log('   +62 812 3456 7890 ->', wa.normalizePhone('+62 812 3456 7890'));
    console.log('   abc123            ->', wa.normalizePhone('abc123'));

    console.log('\n2. Ambil 1 akun dari tabel users...');
    const [users] = await pool.query(
      'SELECT id, username, no_hp FROM users ORDER BY id ASC LIMIT 1'
    );

    if (!users.length) {
      console.log('   Tabel users masih kosong. Buat minimal 1 user dulu.');
      return;
    }

    const user = users[0];
    const targetHp = user.no_hp || '081234567890';
    console.log(`   User: ${user.username} (ID: ${user.id}) | No HP dipakai: ${targetHp}`);

    console.log('\n3. Masukkan pesan uji (Amalan Yaumi) ke antrean...');
    const pesan = wa.templates.yaumiReminder({
      nama: user.username,
      tanggalLabel: '23 Desember 2026',
    });

    const queued = await wa.enqueueMessage({
      userId: user.id,
      noHp: targetHp,
      kategori: 'yaumi',
      pesan,
    });
    console.log('   Hasil enqueue:', queued);

    console.log('\n4. Proses antrean WA...');
    await wa.processQueue();

    console.log('\n5. Cek status terakhir di wa_notification_logs...');
    const [logs] = await pool.query(
      'SELECT id, user_id, no_hp, kategori, status, attempts, error_message, sent_at FROM wa_notification_logs ORDER BY id DESC LIMIT 3'
    );
    console.table(logs);
  } catch (err) {
    console.error('\nERROR SAAT TES:', err.message);
  } finally {
    await pool.end();
  }
}

runTest();