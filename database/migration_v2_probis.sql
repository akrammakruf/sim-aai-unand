USE db_aai_unand;

DELIMITER $$

DROP PROCEDURE IF EXISTS sp_migrate_sim_aai_v2 $$
CREATE PROCEDURE sp_migrate_sim_aai_v2()
BEGIN
  -- 1. Tambah kolom fakultas_id & pembina_id pada tabel users
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'fakultas_id'
  ) THEN
    ALTER TABLE users
      ADD COLUMN fakultas_id INT UNSIGNED NULL AFTER role_id,
      ADD CONSTRAINT fk_users_fakultas FOREIGN KEY (fakultas_id) REFERENCES fakultas(id) ON UPDATE CASCADE ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'pembina_id'
  ) THEN
    ALTER TABLE users
      ADD COLUMN pembina_id INT UNSIGNED NULL COMMENT 'Atasan langsung pada hirarki Pembina -> Asisten' AFTER fakultas_id,
      ADD CONSTRAINT fk_users_pembina FOREIGN KEY (pembina_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL;
  END IF;

  -- 2. Tambah kolom pembina_id pada tabel mentor (asisten)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mentor' AND COLUMN_NAME = 'pembina_id'
  ) THEN
    ALTER TABLE mentor
      ADD COLUMN pembina_id INT UNSIGNED NULL COMMENT 'User ID Pembina (Dosen PAI / Mentor Lanjutan)' AFTER user_id,
      ADD CONSTRAINT fk_mentor_pembina FOREIGN KEY (pembina_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL;
  END IF;

  -- 3. Tambah prodi_id & pembina_id pada kelompok (1 Prodi + 1 Dosen Agama/Pembina)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kelompok' AND COLUMN_NAME = 'prodi_id'
  ) THEN
    ALTER TABLE kelompok
      ADD COLUMN prodi_id INT UNSIGNED NULL AFTER periode_id,
      ADD CONSTRAINT fk_kelompok_prodi FOREIGN KEY (prodi_id) REFERENCES program_studi(id) ON UPDATE CASCADE ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kelompok' AND COLUMN_NAME = 'pembina_id'
  ) THEN
    ALTER TABLE kelompok
      ADD COLUMN pembina_id INT UNSIGNED NULL COMMENT 'User ID Pembina / Dosen Agama kelompok' AFTER mentor_id,
      ADD CONSTRAINT fk_kelompok_pembina FOREIGN KEY (pembina_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL;
  END IF;

  -- 4. Kolom Kuesioner Pemantik Awal & Kesiapan Mentoring Lanjutan pada pendaftaran_periode
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pendaftaran_periode' AND COLUMN_NAME = 'kuesioner_selesai'
  ) THEN
    ALTER TABLE pendaftaran_periode
      ADD COLUMN kuesioner_selesai TINYINT(1) NOT NULL DEFAULT 0 AFTER status_kelulusan,
      ADD COLUMN jawaban_semua_agama ENUM('benar', 'tidak') NULL AFTER kuesioner_selesai,
      ADD COLUMN jawaban_jilbab ENUM('setuju', 'tidak_setuju') NULL AFTER jawaban_semua_agama,
      ADD COLUMN alasan_jilbab TEXT NULL AFTER jawaban_jilbab,
      ADD COLUMN kesiapan_mentoring_lanjutan ENUM('belum_diisi', 'siap', 'pertimbangkan', 'tidak') NOT NULL DEFAULT 'belum_diisi' AFTER alasan_jilbab,
      ADD COLUMN catatan_mentoring_lanjutan VARCHAR(255) NULL AFTER kesiapan_mentoring_lanjutan;
  END IF;
END $$

DELIMITER ;
CALL sp_migrate_sim_aai_v2();
DROP PROCEDURE IF EXISTS sp_migrate_sim_aai_v2;

-- =====================================================================
-- 2. PENYELARASAN 4 JENIS AKUN (ROLES) & PERMISSIONS BARU
-- =====================================================================
UPDATE roles
SET nama_role = 'Admin Universitas (M3)',
    deskripsi = 'Lingkar Asisten Universitas / Pembimbing tingkat universitas lintas seluruh fakultas'
WHERE kode_role = 'pengurus';

-- Jika sebelumnya sudah ada role 'dosen', selaraskan menjadi 'pembina' agar akun existing tetap jalan
UPDATE roles
SET kode_role = 'pembina',
    nama_role = 'Pembina (Dosen / Mentor Lanjutan)',
    deskripsi = 'Dosen PAI atau Mentor Lanjutan dengan akses hierarkis terhadap binaan di bawahnya'
WHERE kode_role = 'dosen';

INSERT IGNORE INTO roles (kode_role, nama_role, deskripsi) VALUES
('admin_fakultas', 'Admin Fakultas (Lingkar Asisten)', 'Pengelola pendataan dan kegiatan AAI khusus pada lingkup fakultasnya'),
('pembina', 'Pembina (Dosen / Mentor Lanjutan)', 'Dosen PAI atau Mentor Lanjutan dengan akses hierarkis terhadap binaan di bawahnya');

UPDATE roles
SET nama_role = 'Asisten (Mentor)'
WHERE kode_role = 'mentor';

-- Tambah granular permissions baru
INSERT IGNORE INTO permissions (kode_permission, modul, deskripsi) VALUES
('fakultas.scope', 'rbac', 'Membatasi akses data hanya pada fakultas milik pengguna'),
('grouping_link.manage', 'kelompok', 'Mengelola link pendataan dan unggah pengelompokan fakultas'),
('event.view', 'event', 'Melihat daftar event dan pengingat agenda AAI'),
('event.manage', 'event', 'Membuat dan mengelola event serta reminder kegiatan'),
('sponsor.manage', 'event', 'Mengelola informasi sponsorship pada beranda dan event'),
('materi_video.view', 'materi', 'Mengakses video materi pembinaan berjenjang'),
('materi_video.manage', 'materi', 'Mengelola daftar urutan video materi pembinaan'),
('undangan.manage', 'undangan', 'Menerbitkan undangan spesial pekan ke-3/4 untuk peserta terpilih'),
('wa.notify', 'notifikasi', 'Mengirim pengingat otomatis via WhatsApp Gateway');

-- Pemetaan permission untuk Admin Universitas (pengurus / M3)
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.kode_permission IN (
  'grouping_link.manage', 'event.view', 'event.manage', 'sponsor.manage',
  'materi_video.view', 'materi_video.manage', 'undangan.manage', 'wa.notify'
)
WHERE r.kode_role = 'pengurus';

-- Pemetaan permission untuk Admin Fakultas (Lingkar Asisten Fakultas)
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.kode_permission IN (
  'dashboard.view', 'fakultas.scope',
  'peserta.view', 'peserta.verify', 'peserta.import',
  'mentor.manage', 'kelompok.view', 'kelompok.auto_group', 'kelompok.override', 'grouping_link.manage',
  'pertemuan.view', 'pertemuan.manage', 'laporan.view', 'laporan.validate',
  'rekap.view', 'rekap.export', 'event.view', 'event.manage', 'materi_video.view', 'wa.notify'
)
WHERE r.kode_role = 'admin_fakultas';

-- Pemetaan permission untuk Pembina (Dosen PAI / Mentor Lanjutan)
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.kode_permission IN (
  'dashboard.view', 'kelompok.view', 'pertemuan.view',
  'laporan.view', 'rekap.view', 'rekap.export',
  'event.view', 'materi_video.view', 'undangan.manage'
)
WHERE r.kode_role = 'pembina';

-- Tambah permission event & materi_video untuk Asisten (mentor) & Peserta
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.kode_permission IN ('event.view', 'materi_video.view')
WHERE r.kode_role IN ('mentor', 'peserta');

-- =====================================================================
-- 3. TABEL LINK PENGELOMPOKAN PER FAKULTAS (ADMIN FAKULTAS & M3)
-- =====================================================================
CREATE TABLE IF NOT EXISTS fakultas_grouping_links (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    periode_id INT UNSIGNED NOT NULL,
    fakultas_id INT UNSIGNED NOT NULL,
    token_akses VARCHAR(64) NOT NULL UNIQUE,
    judul_tautan VARCHAR(150) NOT NULL,
    batas_waktu DATETIME NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_by INT UNSIGNED NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_glink_periode FOREIGN KEY (periode_id) REFERENCES periode_akademik(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_glink_fakultas FOREIGN KEY (fakultas_id) REFERENCES fakultas(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_glink_creator FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
    UNIQUE KEY uk_glink_periode_fakultas (periode_id, fakultas_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 4. TABEL EVENT, REMINDER EVENT & SPONSORSHIP (BERANDA DINAMIS)
-- =====================================================================
CREATE TABLE IF NOT EXISTS events (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    periode_id INT UNSIGNED NULL,
    level_scope ENUM('universitas', 'fakultas') NOT NULL DEFAULT 'universitas',
    fakultas_id INT UNSIGNED NULL,
    judul VARCHAR(160) NOT NULL,
    deskripsi TEXT NOT NULL,
    tanggal_acara DATE NOT NULL,
    waktu_mulai TIME NOT NULL,
    waktu_selesai TIME NULL,
    lokasi VARCHAR(160) NOT NULL,
    tautan_eksternal VARCHAR(255) NULL,
    is_pinned_reminder TINYINT(1) NOT NULL DEFAULT 1,
    reminder_wa_sent TINYINT(1) NOT NULL DEFAULT 0,
    status ENUM('terjadwal', 'berlangsung', 'selesai', 'dibatalkan') NOT NULL DEFAULT 'terjadwal',
    created_by INT UNSIGNED NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_event_periode FOREIGN KEY (periode_id) REFERENCES periode_akademik(id) ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_event_fakultas FOREIGN KEY (fakultas_id) REFERENCES fakultas(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_event_creator FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
    INDEX idx_events_tanggal_status (tanggal_acara, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS event_registrations (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    event_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    status_konfirmasi ENUM('hadir', 'batal') NOT NULL DEFAULT 'hadir',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_evreg_event FOREIGN KEY (event_id) REFERENCES events(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_evreg_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
    UNIQUE KEY uk_event_user (event_id, user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sponsors (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nama_sponsor VARCHAR(120) NOT NULL,
    kategori ENUM('utama', 'pendukung', 'media_partner') NOT NULL DEFAULT 'pendukung',
    tagline VARCHAR(200) NULL,
    logo_url VARCHAR(255) NULL,
    website_url VARCHAR(255) NULL,
    urutan TINYINT UNSIGNED NOT NULL DEFAULT 1,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- =====================================================================
-- 5. TABEL VIDEO MATERI BERJENJANG (SEQUENTIAL UNLOCK)
-- =====================================================================
CREATE TABLE IF NOT EXISTS materi_videos (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    periode_id INT UNSIGNED NULL,
    urutan_ke TINYINT UNSIGNED NOT NULL,
    judul VARCHAR(160) NOT NULL,
    deskripsi TEXT NULL,
    video_url VARCHAR(255) NOT NULL,
    durasi_menit SMALLINT UNSIGNED NOT NULL DEFAULT 15,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_video_urutan (urutan_ke, is_active)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS materi_video_progress (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    video_id INT UNSIGNED NOT NULL,
    completed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_vprog_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_vprog_video FOREIGN KEY (video_id) REFERENCES materi_videos(id) ON UPDATE CASCADE ON DELETE CASCADE,
    UNIQUE KEY uk_user_video (user_id, video_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 6. TABEL UNDANGAN SPESIAL (PEKAN KE-3 / KE-4) & LOG WHATSAPP
-- =====================================================================
CREATE TABLE IF NOT EXISTS special_invitations (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    periode_id INT UNSIGNED NOT NULL,
    pekan_ke TINYINT UNSIGNED NOT NULL DEFAULT 3,
    judul VARCHAR(160) NOT NULL,
    pesan_undangan TEXT NOT NULL,
    tanggal_acara DATE NOT NULL,
    waktu_acara TIME NOT NULL,
    lokasi VARCHAR(160) NOT NULL,
    created_by INT UNSIGNED NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_spinv_periode FOREIGN KEY (periode_id) REFERENCES periode_akademik(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_spinv_creator FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS special_invitation_recipients (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    invitation_id INT UNSIGNED NOT NULL,
    pendaftaran_id INT UNSIGNED NOT NULL,
    status_rsvp ENUM('menunggu', 'bersedia', 'berhalangan') NOT NULL DEFAULT 'menunggu',
    wa_sent TINYINT(1) NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_sprec_inv FOREIGN KEY (invitation_id) REFERENCES special_invitations(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_sprec_daftar FOREIGN KEY (pendaftaran_id) REFERENCES pendaftaran_periode(id) ON UPDATE CASCADE ON DELETE CASCADE,
    UNIQUE KEY uk_inv_pendaftaran (invitation_id, pendaftaran_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wa_notifications_log (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NULL,
    no_wa VARCHAR(25) NOT NULL,
    tipe ENUM('yaumi_reminder', 'event_reminder', 'undangan_spesial', 'sistem') NOT NULL DEFAULT 'sistem',
    pesan TEXT NOT NULL,
    status_kirim ENUM('antrian', 'terkirim', 'gagal') NOT NULL DEFAULT 'antrian',
    provider_response VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_walog_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
    INDEX idx_walog_status (status_kirim, created_at)
) ENGINE=InnoDB;