let bcrypt;
try {
  bcrypt = require('bcryptjs');
} catch (e) {
  bcrypt = require('bcrypt');
}

const pesertaRepository = require('./peserta.repository');
const akademikService = require('../akademik/akademik.service');
const notifService = require('../notifikasi/notif.service');
const { parseCsvBuffer } = require('../../core/utils/csvHelper');
const { buildPagination } = require('../../core/utils/paginator');
const { buildAccessScope } = require('../../core/middlewares/rbac');

async function getPesertaIndexData(query, currentUser) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  const { fakultas: allFakultas } = await akademikService.getCachedFakultasProdi();
  const scope = buildAccessScope(currentUser);

  const fakultasIdScoped = scope.isFakultasAdmin ? String(scope.fakultasId || '-1') : '';
  const fakultas = scope.isFakultasAdmin
    ? allFakultas.filter((f) => Number(f.id) === Number(scope.fakultasId))
    : allFakultas;

  if (!activePeriode) {
    return {
      activePeriode: null,
      fakultas,
      isFakultasAdmin: scope.isFakultasAdmin,
      pesertaList: [],
      stats: { total: 0, terverifikasi: 0, pending: 0, ditolak: 0 },
      pagination: buildPagination(1, 25, 0),
      filters: { status_verifikasi: '', jenis_kelamin: '', fakultas_id: fakultasIdScoped, search: '' }
    };
  }

  const filters = {
    status_verifikasi: String(query.status_verifikasi || '').trim(),
    jenis_kelamin: String(query.jenis_kelamin || '').trim(),
    fakultas_id: scope.isFakultasAdmin ? fakultasIdScoped : String(query.fakultas_id || '').trim(),
    search: String(query.search || '').trim()
  };

  const stats = await pesertaRepository.getStatsByPeriode(
    activePeriode.id,
    scope.isFakultasAdmin ? (scope.fakultasId || -1) : null
  );
  const initMeta = buildPagination(query.page, 25, 0);

  const { rows, total } = await pesertaRepository.findPaginatedPeserta({
    periodeId: activePeriode.id,
    statusVerifikasi: filters.status_verifikasi,
    jenisKelamin: filters.jenis_kelamin,
    fakultasId: filters.fakultas_id,
    search: filters.search,
    limit: initMeta.limit,
    offset: initMeta.offset
  });

  const pagination = buildPagination(query.page, 25, total);
  let finalRows = rows;
  if (pagination.offset !== initMeta.offset && total > 0) {
    const refetched = await pesertaRepository.findPaginatedPeserta({
      periodeId: activePeriode.id,
      statusVerifikasi: filters.status_verifikasi,
      jenisKelamin: filters.jenis_kelamin,
      fakultasId: filters.fakultas_id,
      search: filters.search,
      limit: pagination.limit,
      offset: pagination.offset
    });
    finalRows = refetched.rows;
  }

  return {
    activePeriode,
    fakultas,
    isFakultasAdmin: scope.isFakultasAdmin,
    pesertaList: finalRows,
    stats,
    pagination,
    filters
  };
}

async function verifySinglePeserta(pendaftaranId, statusBaru, currentUser) {
  if (!['terverifikasi', 'ditolak'].includes(statusBaru)) {
    return { success: false, message: 'Status verifikasi tidak valid.' };
  }

  const detail = await pesertaRepository.findPendaftaranDetailById(pendaftaranId);
  if (!detail) {
    return { success: false, message: 'Data pendaftaran peserta tidak ditemukan.' };
  }

  const scope = buildAccessScope(currentUser);
  if (scope.isFakultasAdmin && Number(detail.fakultas_id) !== Number(scope.fakultasId)) {
    return {
      success: false,
      message: 'Akses ditolak: Mahasiswa tersebut terdaftar pada fakultas lain.'
    };
  }

  await pesertaRepository.updateVerificationStatus(pendaftaranId, statusBaru);

  const judul = statusBaru === 'terverifikasi'
    ? 'Pendaftaran AAI Terverifikasi'
    : 'Pendaftaran AAI Ditolak';
  const pesan = statusBaru === 'terverifikasi'
    ? `Selamat ${detail.nama_lengkap}, pendaftaran Asistensi Agama Islam Anda telah diverifikasi oleh pengurus.`
    : `Mohon maaf ${detail.nama_lengkap}, pendaftaran AAI Anda ditolak. Silakan hubungi Pengurus AAI untuk informasi lebih lanjut.`;

  await notifService.notifyUsers(
    [{ userId: detail.user_id, email: detail.email, no_hp: detail.no_hp }],
    { judul, pesan, tipe: 'sistem', tautanUrl: '/dashboard', sendEmail: true, sendWhatsApp: true }
  );

  return {
    success: true,
    detail,
    statusLama: detail.status_verifikasi,
    statusBaru
  };
}

async function verifyAllPending(currentUser) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Tidak ada periode akademik aktif.' };
  }

  const scope = buildAccessScope(currentUser);
  const fakultasIdFilter = scope.isFakultasAdmin ? (scope.fakultasId || -1) : null;

  const { updatedCount, verifiedUsers } = await pesertaRepository.bulkVerifyPendingByPeriode(
    activePeriode.id,
    fakultasIdFilter
  );

  if (verifiedUsers.length > 0) {
    await notifService.notifyUsers(verifiedUsers, {
      judul: 'Pendaftaran AAI Terverifikasi',
      pesan: 'Pendaftaran Asistensi Agama Islam Anda telah diverifikasi oleh Pengurus AAI.',
      tipe: 'sistem',
      tautanUrl: '/dashboard',
      sendWhatsApp: true
    });
  }

  return { success: true, updatedCount };
}

function normalizeGender(val) {
  const clean = String(val || '').trim().toUpperCase();
  if (['L', 'LAKI-LAKI', 'IKHWAN', 'PRIA'].includes(clean)) return 'L';
  if (['P', 'PEREMPUAN', 'AKHWAT', 'WANITA'].includes(clean)) return 'P';
  return null;
}

/**
 * Tahap 1 Impor CSV: Dry-Run Validation & Preview sebelum disimpan ke database
 */
async function previewCsvImport(fileBuffer, currentUser) {
  const activePeriode = await akademikService.getCachedActivePeriode();
  if (!activePeriode) {
    return { success: false, message: 'Aktifkan periode akademik terlebih dahulu sebelum mengimpor data peserta.' };
  }

  const scope = buildAccessScope(currentUser);
  if (scope.isFakultasAdmin && !scope.fakultasId) {
    return { success: false, message: 'Akun Admin Fakultas Anda belum terikat pada fakultas manapun.' };
  }

  let rawRecords;
  try {
    rawRecords = parseCsvBuffer(fileBuffer);
  } catch (err) {
    return { success: false, message: `Gagal membaca struktur CSV: ${err.message}` };
  }

  if (!rawRecords || rawRecords.length === 0) {
    return { success: false, message: 'Berkas CSV kosong atau tidak memiliki baris data.' };
  }

  if (rawRecords.length > 2000) {
    return { success: false, message: 'Maksimal 2.000 baris per sekali unggah CSV demi menjaga stabilitas memori.' };
  }

  const { prodi } = await akademikService.getCachedFakultasProdi();
  const { pesertaByNim, userByEmail, userByUsername, registeredPesertaIds } =
    await pesertaRepository.getExistingLookupMaps(activePeriode.id);

  const seenNims = new Set();
  const seenEmails = new Set();

  const previewRows = [];
  const validRowsForCommit = [];
  const summary = { total: rawRecords.length, validNew: 0, validRetake: 0, skipped: 0, error: 0 };

  rawRecords.forEach((raw, index) => {
    const rowNumber = index + 2;
    const nim = String(raw.nim || '').trim().toUpperCase();
    const namaLengkap = String(raw.nama_lengkap || raw.nama || '').trim();
    const email = String(raw.email || '').trim().toLowerCase();
    const gender = normalizeGender(raw.jenis_kelamin || raw.gender);
    const kodeFakultas = String(raw.kode_fakultas || '').trim().toUpperCase();
    const namaProdi = String(raw.nama_prodi || raw.prodi || '').trim();
    const angkatan = parseInt(String(raw.angkatan || '').trim(), 10);
    const noHp = String(raw.no_hp || raw.hp || '').trim();

    const errors = [];
    if (!nim || !/^[A-Z0-9]{6,20}$/.test(nim)) errors.push('NIM tidak valid (6-20 karakter alfanumerik)');
    if (!namaLengkap || namaLengkap.length < 3) errors.push('Nama lengkap wajib diisi');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Format email tidak valid');
    if (!gender) errors.push('Jenis kelamin harus L/P atau Ikhwan/Akhwat');
    if (!angkatan || angkatan < 2015 || angkatan > 2035) errors.push('Tahun angkatan tidak valid');

    const matchedProdi = prodi.find((p) => {
      const prodiMatch = p.nama_prodi.toLowerCase() === namaProdi.toLowerCase();
      if (!prodiMatch) return false;
      if (kodeFakultas) return p.kode_fakultas.toUpperCase() === kodeFakultas;
      return true;
    });

    if (!matchedProdi) {
      errors.push(`Program studi "${namaProdi}" tidak cocok dengan master data`);
    } else if (scope.isFakultasAdmin && Number(matchedProdi.fakultas_id) !== Number(scope.fakultasId)) {
      errors.push(`Program studi "${matchedProdi.nama_prodi}" berada di luar lingkup fakultas Anda`);
    }

    if (nim && seenNims.has(nim)) errors.push('NIM duplikat di dalam file CSV');
    if (email && seenEmails.has(email)) errors.push('Email duplikat di dalam file CSV');

    if (nim) seenNims.add(nim);
    if (email) seenEmails.add(email);

    if (errors.length > 0) {
      summary.error += 1;
      previewRows.push({
        rowNumber,
        nim,
        nama_lengkap: namaLengkap,
        email,
        jenis_kelamin: gender || '-',
        nama_prodi: namaProdi,
        angkatan: isNaN(angkatan) ? '-' : angkatan,
        status: 'error',
        keterangan: errors.join('; ')
      });
      return;
    }

    const existingPeserta = pesertaByNim.get(nim);
    if (existingPeserta) {
      if (registeredPesertaIds.has(existingPeserta.peserta_id)) {
        summary.skipped += 1;
        previewRows.push({
          rowNumber,
          nim,
          nama_lengkap: namaLengkap,
          email,
          jenis_kelamin: gender,
          nama_prodi: matchedProdi.nama_prodi,
          angkatan,
          status: 'skip',
          keterangan: 'Sudah terdaftar pada periode aktif (dilewati)'
        });
        return;
      }

      summary.validRetake += 1;
      previewRows.push({
        rowNumber,
        nim,
        nama_lengkap: namaLengkap,
        email: existingPeserta.email,
        jenis_kelamin: gender,
        nama_prodi: matchedProdi.nama_prodi,
        angkatan,
        status: 'valid_retake',
        keterangan: 'Peserta mengulang: didaftarkan ke periode aktif & akun diaktifkan kembali'
      });

      validRowsForCommit.push({
        mode: 'retake',
        existingPesertaId: existingPeserta.peserta_id,
        existingUserId: existingPeserta.user_id,
        nim,
        nama_lengkap: namaLengkap,
        jenis_kelamin: gender,
        prodi_id: matchedProdi.id,
        fakultas_id: matchedProdi.fakultas_id,
        angkatan,
        no_hp: noHp
      });
      return;
    }

    if (userByUsername.has(nim)) {
      summary.error += 1;
      previewRows.push({
        rowNumber,
        nim,
        nama_lengkap: namaLengkap,
        email,
        jenis_kelamin: gender,
        nama_prodi: matchedProdi.nama_prodi,
        angkatan,
        status: 'error',
        keterangan: 'NIM sudah terdaftar sebagai akun Asisten/Pengurus'
      });
      return;
    }

    if (userByEmail.has(email)) {
      summary.error += 1;
      previewRows.push({
        rowNumber,
        nim,
        nama_lengkap: namaLengkap,
        email,
        jenis_kelamin: gender,
        nama_prodi: matchedProdi.nama_prodi,
        angkatan,
        status: 'error',
        keterangan: 'Alamat email sudah digunakan oleh akun lain'
      });
      return;
    }

    summary.validNew += 1;
    previewRows.push({
      rowNumber,
      nim,
      nama_lengkap: namaLengkap,
      email,
      jenis_kelamin: gender,
      nama_prodi: matchedProdi.nama_prodi,
      angkatan,
      status: 'valid_new',
      keterangan: 'Peserta baru: akun otomatis dibuat (password awal = NIM)'
    });

    validRowsForCommit.push({
      mode: 'new',
      nim,
      nama_lengkap: namaLengkap,
      email,
      jenis_kelamin: gender,
      prodi_id: matchedProdi.id,
      fakultas_id: matchedProdi.fakultas_id,
      angkatan,
      no_hp: noHp
    });
  });

  return {
    success: true,
    periodeId: activePeriode.id,
    summary,
    previewRows,
    validRowsForCommit
  };
}

/**
 * Tahap 2 Impor CSV: Hashing & Commit Transaksi Atomik ke Database
 */
async function executeCsvCommit(periodeId, validRowsForCommit) {
  if (!Array.isArray(validRowsForCommit) || validRowsForCommit.length === 0) {
    return { success: false, message: 'Tidak ada baris valid untuk disimpan.' };
  }

  const preparedRows = await Promise.all(
    validRowsForCommit.map(async (row) => {
      if (row.mode === 'new') {
        const passwordHash = await bcrypt.hash(row.nim, 10);
        return { ...row, passwordHash };
      }
      return row;
    })
  );

  const result = await pesertaRepository.commitBulkImport(periodeId, preparedRows);
  return {
    success: true,
    ...result
  };
}

module.exports = {
  getPesertaIndexData,
  verifySinglePeserta,
  verifyAllPending,
  previewCsvImport,
  executeCsvCommit
};