CREATE DATABASE IF NOT EXISTS db_aai_unand
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE db_aai_unand;

-- =====================================================================
-- 1. MODUL RBAC DINAMIS (ROLES, PERMISSIONS, ROLE_PERMISSIONS, USERS)
-- =====================================================================
CREATE TABLE roles (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kode_role VARCHAR(30) NOT NULL UNIQUE,
    nama_role VARCHAR(60) NOT NULL,
    deskripsi VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE permissions (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kode_permission VARCHAR(60) NOT NULL UNIQUE,
    modul VARCHAR(40) NOT NULL,
    deskripsi VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE role_permissions (
    role_id INT UNSIGNED NOT NULL,
    permission_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (role_id, permission_id),
    CONSTRAINT fk_rp_role
        FOREIGN KEY (role_id) REFERENCES roles(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_rp_permission
        FOREIGN KEY (permission_id) REFERENCES permissions(id)
        ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    role_id INT UNSIGNED NOT NULL,
    username VARCHAR(30) NOT NULL UNIQUE COMMENT 'NIM untuk peserta/mentor atau username pengurus',
    email VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    must_change_password TINYINT(1) NOT NULL DEFAULT 0,
    last_login_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_users_role
        FOREIGN KEY (role_id) REFERENCES roles(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    INDEX idx_users_role_active (role_id, is_active)
) ENGINE=InnoDB;

-- =====================================================================
-- 2. MODUL AKADEMIK & MASTER DATA (3NF)
-- =====================================================================
CREATE TABLE periode_akademik (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tahun_ajaran VARCHAR(20) NOT NULL,
    semester ENUM('Ganjil', 'Genap') NOT NULL,
    status ENUM('persiapan', 'aktif', 'selesai', 'arsip') NOT NULL DEFAULT 'persiapan',
    batas_hari_laporan TINYINT UNSIGNED NOT NULL DEFAULT 3,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_periode (tahun_ajaran, semester),
    INDEX idx_periode_status (status)
) ENGINE=InnoDB;

CREATE TABLE fakultas (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kode_fakultas VARCHAR(15) NOT NULL UNIQUE,
    nama_fakultas VARCHAR(100) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE program_studi (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    fakultas_id INT UNSIGNED NOT NULL,
    nama_prodi VARCHAR(100) NOT NULL,
    CONSTRAINT fk_prodi_fakultas
        FOREIGN KEY (fakultas_id) REFERENCES fakultas(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    INDEX idx_prodi_fakultas (fakultas_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 3. MODUL PESERTA, MENTOR, & KELOMPOK
-- =====================================================================
CREATE TABLE mahasiswa_peserta (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL UNIQUE,
    nim VARCHAR(20) NOT NULL UNIQUE,
    nama_lengkap VARCHAR(120) NOT NULL,
    jenis_kelamin ENUM('L', 'P') NOT NULL COMMENT 'L = Ikhwan, P = Akhwat',
    prodi_id INT UNSIGNED NOT NULL,
    angkatan YEAR NOT NULL,
    no_hp VARCHAR(20) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_peserta_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_peserta_prodi
        FOREIGN KEY (prodi_id) REFERENCES program_studi(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    INDEX idx_peserta_gender (jenis_kelamin),
    INDEX idx_peserta_nama (nama_lengkap)
) ENGINE=InnoDB;

CREATE TABLE pendaftaran_periode (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    peserta_id INT UNSIGNED NOT NULL,
    periode_id INT UNSIGNED NOT NULL,
    status_verifikasi ENUM('pending', 'terverifikasi', 'ditolak') NOT NULL DEFAULT 'pending',
    status_kelulusan ENUM('berjalan', 'lulus', 'tidak_lulus') NOT NULL DEFAULT 'berjalan',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_daftar_peserta
        FOREIGN KEY (peserta_id) REFERENCES mahasiswa_peserta(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_daftar_periode
        FOREIGN KEY (periode_id) REFERENCES periode_akademik(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE KEY uk_peserta_periode (peserta_id, periode_id),
    INDEX idx_daftar_periode_status (periode_id, status_verifikasi)
) ENGINE=InnoDB;

CREATE TABLE mentor (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL UNIQUE,
    nim VARCHAR(20) NOT NULL UNIQUE,
    nama_lengkap VARCHAR(120) NOT NULL,
    jenis_kelamin ENUM('L', 'P') NOT NULL COMMENT 'L = Ikhwan, P = Akhwat',
    prodi_id INT UNSIGNED NOT NULL,
    no_hp VARCHAR(20) NULL,
    kapasitas_maks TINYINT UNSIGNED NOT NULL DEFAULT 15,
    status_aktif TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_mentor_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_mentor_prodi
        FOREIGN KEY (prodi_id) REFERENCES program_studi(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    INDEX idx_mentor_gender_aktif (jenis_kelamin, status_aktif)
) ENGINE=InnoDB;

CREATE TABLE kelompok (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    periode_id INT UNSIGNED NOT NULL,
    mentor_id INT UNSIGNED NOT NULL,
    nama_kelompok VARCHAR(60) NOT NULL,
    kategori_gender ENUM('Ikhwan', 'Akhwat') NOT NULL,
    kapasitas TINYINT UNSIGNED NOT NULL DEFAULT 15,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_kelompok_periode
        FOREIGN KEY (periode_id) REFERENCES periode_akademik(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_kelompok_mentor
        FOREIGN KEY (mentor_id) REFERENCES mentor(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE KEY uk_nama_kelompok_periode (periode_id, nama_kelompok),
    INDEX idx_kelompok_periode_mentor (periode_id, mentor_id)
) ENGINE=InnoDB;

CREATE TABLE anggota_kelompok (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kelompok_id INT UNSIGNED NOT NULL,
    pendaftaran_id INT UNSIGNED NOT NULL,
    tanggal_gabung DATE NOT NULL,
    status_keanggotaan ENUM('aktif', 'pindah', 'nonaktif') NOT NULL DEFAULT 'aktif',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_anggota_kelompok
        FOREIGN KEY (kelompok_id) REFERENCES kelompok(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_anggota_pendaftaran
        FOREIGN KEY (pendaftaran_id) REFERENCES pendaftaran_periode(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    UNIQUE KEY uk_kelompok_pendaftaran (kelompok_id, pendaftaran_id),
    INDEX idx_anggota_pendaftaran_status (pendaftaran_id, status_keanggotaan)
) ENGINE=InnoDB;

-- =====================================================================
-- 4. MODUL PERTEMUAN, ABSENSI, & LAPORAN KEGIATAN
-- =====================================================================
CREATE TABLE jadwal_pertemuan (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kelompok_id INT UNSIGNED NOT NULL,
    pertemuan_ke TINYINT UNSIGNED NOT NULL,
    topik_materi VARCHAR(150) NOT NULL,
    tanggal DATE NOT NULL,
    waktu_mulai TIME NOT NULL,
    waktu_selesai TIME NOT NULL,
    lokasi VARCHAR(120) NOT NULL,
    metode ENUM('luring', 'daring') NOT NULL DEFAULT 'luring',
    status_pertemuan ENUM('terjadwal', 'terlaksana', 'dibatalkan') NOT NULL DEFAULT 'terjadwal',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_jadwal_kelompok
        FOREIGN KEY (kelompok_id) REFERENCES kelompok(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    UNIQUE KEY uk_kelompok_pertemuan (kelompok_id, pertemuan_ke),
    INDEX idx_jadwal_tanggal_status (tanggal, status_pertemuan)
) ENGINE=InnoDB;

CREATE TABLE absensi (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    jadwal_id INT UNSIGNED NOT NULL,
    pendaftaran_id INT UNSIGNED NOT NULL,
    status_kehadiran ENUM('hadir', 'izin', 'sakit', 'alpa') NOT NULL DEFAULT 'alpa',
    catatan VARCHAR(255) NULL,
    waktu_catat TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_absensi_jadwal
        FOREIGN KEY (jadwal_id) REFERENCES jadwal_pertemuan(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_absensi_pendaftaran
        FOREIGN KEY (pendaftaran_id) REFERENCES pendaftaran_periode(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    UNIQUE KEY uk_jadwal_pendaftaran (jadwal_id, pendaftaran_id),
    INDEX idx_absensi_pendaftaran_status (pendaftaran_id, status_kehadiran)
) ENGINE=InnoDB;

CREATE TABLE laporan_kegiatan (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    jadwal_id INT UNSIGNED NOT NULL UNIQUE,
    mentor_id INT UNSIGNED NOT NULL,
    ringkasan_materi TEXT NOT NULL,
    kendala TEXT NULL,
    is_terlambat TINYINT(1) NOT NULL DEFAULT 0,
    status_validasi ENUM('menunggu', 'disetujui', 'revisi') NOT NULL DEFAULT 'menunggu',
    catatan_pengurus TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_laporan_jadwal
        FOREIGN KEY (jadwal_id) REFERENCES jadwal_pertemuan(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_laporan_mentor
        FOREIGN KEY (mentor_id) REFERENCES mentor(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    INDEX idx_laporan_status (status_validasi)
) ENGINE=InnoDB;

-- =====================================================================
-- 5. MODUL NOTIFIKASI, AUDIT LOG, & COLD ARCHIVE (> 2 TAHUN)
-- =====================================================================
CREATE TABLE notifications (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    judul VARCHAR(120) NOT NULL,
    pesan TEXT NOT NULL,
    tipe ENUM('kelompok', 'jadwal', 'absensi', 'laporan', 'sistem') NOT NULL DEFAULT 'sistem',
    tautan_url VARCHAR(255) NULL,
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_notif_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    INDEX idx_notif_user_unread (user_id, is_read, created_at)
) ENGINE=InnoDB;

CREATE TABLE activity_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NULL,
    username_snapshot VARCHAR(30) NOT NULL,
    role_snapshot VARCHAR(30) NOT NULL,
    aksi VARCHAR(40) NOT NULL,
    modul VARCHAR(40) NOT NULL,
    record_id VARCHAR(50) NULL,
    data_lama JSON NULL,
    data_baru JSON NULL,
    ip_address VARCHAR(45) NULL,
    user_agent VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_log_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    INDEX idx_log_modul_waktu (modul, created_at),
    INDEX idx_log_user_waktu (user_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE archive_absensi (
    id INT UNSIGNED PRIMARY KEY,
    periode_id INT UNSIGNED NOT NULL,
    jadwal_id INT UNSIGNED NOT NULL,
    pendaftaran_id INT UNSIGNED NOT NULL,
    status_kehadiran ENUM('hadir', 'izin', 'sakit', 'alpa') NOT NULL,
    catatan VARCHAR(255) NULL,
    waktu_catat TIMESTAMP NOT NULL,
    archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_arch_absensi_periode (periode_id, pendaftaran_id)
) ENGINE=InnoDB;

CREATE TABLE archive_activity_logs (
    id BIGINT UNSIGNED PRIMARY KEY,
    user_id INT UNSIGNED NULL,
    username_snapshot VARCHAR(30) NOT NULL,
    role_snapshot VARCHAR(30) NOT NULL,
    aksi VARCHAR(40) NOT NULL,
    modul VARCHAR(40) NOT NULL,
    record_id VARCHAR(50) NULL,
    data_lama JSON NULL,
    data_baru JSON NULL,
    ip_address VARCHAR(45) NULL,
    created_at TIMESTAMP NOT NULL,
    archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_arch_log_waktu (created_at)
) ENGINE=InnoDB;