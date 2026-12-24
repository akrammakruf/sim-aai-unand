const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const memoryStorage = multer.memoryStorage();

function csvFileFilter(req, file, cb) {
  const allowedMimes = [
    'text/csv',
    'application/csv',
    'application/vnd.ms-excel',
    'text/plain'
  ];
  const isCsvExt = file.originalname.toLowerCase().endsWith('.csv');

  if (allowedMimes.includes(file.mimetype) || isCsvExt) {
    return cb(null, true);
  }

  const err = new Error('Format berkas tidak didukung. Harap unggah berkas berformat .CSV.');
  err.statusCode = 400;
  return cb(err, false);
}

const uploadCsvMiddleware = multer({
  storage: memoryStorage,
  fileFilter: csvFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024 // Maksimal 5 MB
  }
});

// Penyimpanan foto dokumentasi laporan kegiatan
const laporanUploadDir = path.join(process.cwd(), 'public', 'uploads', 'laporan');
fs.mkdirSync(laporanUploadDir, { recursive: true });

const fotoDiskStorage = multer.diskStorage({
  destination(req, file, cb) {
    cb(null, laporanUploadDir);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const rand = crypto.randomBytes(6).toString('hex');
    cb(null, `laporan-${Date.now()}-${rand}${ext}`);
  }
});

function imageFileFilter(req, file, cb) {
  const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  const allowedExts = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();

  if (allowedMimes.includes(file.mimetype) && allowedExts.includes(ext)) {
    return cb(null, true);
  }

  const err = new Error('Format foto tidak valid. Gunakan berkas JPG, JPEG, PNG, atau WEBP.');
  err.statusCode = 400;
  return cb(err, false);
}

const uploadFotoLaporanMiddleware = multer({
  storage: fotoDiskStorage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: 3 * 1024 * 1024 // Maksimal 3 MB
  }
});

module.exports = {
  uploadCsvMiddleware,
  uploadFotoLaporanMiddleware
};