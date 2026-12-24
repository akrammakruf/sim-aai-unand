USE db_aai_unand;

-- 1. Seed Roles
INSERT IGNORE INTO roles (kode_role, nama_role, deskripsi) VALUES
('pengurus', 'Pengurus AAI', 'Administrator pengelola program Asistensi Agama Islam Universitas Andalas'),
('mentor', 'Mentor / Asisten', 'Pendamping kelompok kecil Asistensi Agama Islam'),
('peserta', 'Mahasiswa Peserta', 'Mahasiswa peserta kegiatan Asistensi Agama Islam');

-- 2. Seed Granular Permissions
INSERT IGNORE INTO permissions (kode_permission, modul, deskripsi) VALUES
('dashboard.view', 'dashboard', 'Melihat halaman dashboard utama'),
('periode.manage', 'akademik', 'Mengelola periode akademik dan master fakultas/prodi'),
('periode.archive', 'akademik', 'Mengarsipkan data periode akademik berusia > 2 tahun'),
('peserta.view', 'peserta', 'Melihat daftar mahasiswa peserta asistensi'),
('peserta.verify', 'peserta', 'Memverifikasi pendaftaran mahasiswa peserta'),
('peserta.import', 'peserta', 'Melakukan impor massal data peserta via CSV'),
('mentor.manage', 'mentor', 'Mengelola data dan kuota mentor'),
('kelompok.view', 'kelompok', 'Melihat data kelompok asistensi'),
('kelompok.auto_group', 'kelompok', 'Menjalankan algoritma pembagian kelompok otomatis'),
('kelompok.override', 'kelompok', 'Memindahkan anggota atau mengubah mentor secara manual'),
('pertemuan.view', 'pertemuan', 'Melihat jadwal pertemuan asistensi'),
('pertemuan.manage', 'pertemuan', 'Membuat dan mengubah jadwal pertemuan kelompok'),
('absensi.input', 'pertemuan', 'Mencatat dan memperbarui presensi peserta'),
('laporan.view', 'laporan', 'Melihat laporan kegiatan kelompok'),
('laporan.submit', 'laporan', 'Mengirim laporan pelaksanaan kegiatan kelompok'),
('laporan.validate', 'laporan', 'Menyetujui atau meminta revisi laporan mentor'),
('rekap.view', 'rekapitulasi', 'Melihat rekapitulasi kehadiran dan status kelulusan'),
('rekap.export', 'rekapitulasi', 'Mengekspor laporan rekapitulasi ke format CSV'),
('audit.view', 'audit-archive', 'Melihat jejak audit (activity logs) sistem'),
('rbac.manage', 'rbac', 'Mengelola akun pengguna, peran, dan matriks hak akses');

-- 3. Pemetaan Permission untuk Pengurus AAI
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.kode_permission IN (
    'dashboard.view', 'periode.manage', 'periode.archive',
    'peserta.view', 'peserta.verify', 'peserta.import',
    'mentor.manage', 'kelompok.view', 'kelompok.auto_group', 'kelompok.override',
    'pertemuan.view', 'pertemuan.manage', 'laporan.view', 'laporan.validate',
    'rekap.view', 'rekap.export', 'audit.view', 'rbac.manage'
)
WHERE r.kode_role = 'pengurus';

-- 4. Pemetaan Permission untuk Mentor
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.kode_permission IN (
    'dashboard.view', 'kelompok.view',
    'pertemuan.view', 'pertemuan.manage', 'absensi.input',
    'laporan.view', 'laporan.submit', 'rekap.view'
)
WHERE r.kode_role = 'mentor';

-- 5. Pemetaan Permission untuk Peserta
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.kode_permission IN (
    'dashboard.view', 'kelompok.view', 'pertemuan.view'
)
WHERE r.kode_role = 'peserta';

-- 6. Seed Master Fakultas & Program Studi Universitas Andalas
INSERT IGNORE INTO fakultas (kode_fakultas, nama_fakultas) VALUES
('FTI', 'Fakultas Teknologi Informasi'),
('FT', 'Fakultas Teknik'),
('FEB', 'Fakultas Ekonomi dan Bisnis'),
('FK', 'Fakultas Kedokteran');

INSERT IGNORE INTO program_studi (id, fakultas_id, nama_prodi) VALUES
(1, (SELECT id FROM fakultas WHERE kode_fakultas = 'FTI'), 'Sistem Informasi'),
(2, (SELECT id FROM fakultas WHERE kode_fakultas = 'FTI'), 'Teknik Komputer'),
(3, (SELECT id FROM fakultas WHERE kode_fakultas = 'FTI'), 'Informatika'),
(4, (SELECT id FROM fakultas WHERE kode_fakultas = 'FT'), 'Teknik Sipil'),
(5, (SELECT id FROM fakultas WHERE kode_fakultas = 'FEB'), 'Manajemen'),
(6, (SELECT id FROM fakultas WHERE kode_fakultas = 'FK'), 'Pendidikan Dokter');

-- 7. Seed Periode Akademik Aktif
INSERT IGNORE INTO periode_akademik (tahun_ajaran, semester, status, batas_hari_laporan)
VALUES ('2026/2027', 'Ganjil', 'aktif', 3);

-- 8. Seed Akun Pengujian (Password default semua akun: "password")
-- Hash bcrypt untuk "password": $2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi
INSERT IGNORE INTO users (role_id, username, email, password_hash, is_active, must_change_password)
VALUES
((SELECT id FROM roles WHERE kode_role = 'pengurus'), 'admin_aai', 'admin.aai@unand.ac.id', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 1, 0),
((SELECT id FROM roles WHERE kode_role = 'mentor'), '2211521001', 'mentor.ahmad@student.unand.ac.id', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 1, 0),
((SELECT id FROM roles WHERE kode_role = 'peserta'), '2611522001', 'peserta.budi@student.unand.ac.id', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 1, 0);

INSERT IGNORE INTO mentor (user_id, nim, nama_lengkap, jenis_kelamin, prodi_id, no_hp, kapasitas_maks, status_aktif)
VALUES (
    (SELECT id FROM users WHERE username = '2211521001'),
    '2211521001',
    'Ahmad Fauzan, S.Kom (Mentor)',
    'L',
    1,
    '081234567890',
    15,
    1
);

INSERT IGNORE INTO mahasiswa_peserta (user_id, nim, nama_lengkap, jenis_kelamin, prodi_id, angkatan, no_hp)
VALUES (
    (SELECT id FROM users WHERE username = '2611522001'),
    '2611522001',
    'Budi Santoso',
    'L',
    1,
    2026,
    '082234567891'
);

INSERT IGNORE INTO pendaftaran_periode (peserta_id, periode_id, status_verifikasi, status_kelulusan)
VALUES (
    (SELECT id FROM mahasiswa_peserta WHERE nim = '2611522001'),
    (SELECT id FROM periode_akademik WHERE status = 'aktif' LIMIT 1),
    'terverifikasi',
    'berjalan'
);