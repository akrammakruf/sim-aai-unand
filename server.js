require('dotenv').config();
const app = require('./src/app');
const { pool } = require('./src/core/config/database');

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  try {
    const connection = await pool.getConnection();
    await connection.ping();
    connection.release();
    console.log('[DB] Koneksi MySQL Pool berhasil terhubung.');

    const server = app.listen(PORT, () => {
      console.log(`[SERVER] SIM-AAI Unand berjalan di http://localhost:${PORT}`);
    });

    const shutdown = async (signal) => {
      console.log(`\n[SYSTEM] Menerima sinyal ${signal}. Menutup server...`);
      server.close(async () => {
        await pool.end();
        console.log('[DB] Seluruh koneksi MySQL Pool ditutup.');
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('[FATAL] Gagal menjalankan server:', error.message);
    process.exit(1);
  }
}

startServer();