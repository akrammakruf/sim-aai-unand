const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Naik 3 tingkat dari src/core/middlewares/ ke root project -> public/uploads/profiles
const uploadDir = path.join(__dirname, '..', '..', '..', 'public', 'uploads', 'profiles');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `profile-${req.session?.user?.id || 'user'}-${Date.now()}${ext}`;
    cb(null, uniqueName);
  }
});

const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
const allowedExts = ['.jpg', '.jpeg', '.png', '.webp'];

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowedMimeTypes.includes(file.mimetype) && allowedExts.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Format file harus JPG, PNG, atau WEBP.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 } // 5 MB
});

const handleUploadProfile = (req, res, next) => {
  upload.single('foto')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        req.uploadError = 'Ukuran foto maksimal 5 MB.';
      } else {
        req.uploadError = `Gagal mengunggah file: ${err.message}`;
      }
    } else if (err) {
      req.uploadError = err.message;
    }
    next();
  });
};

module.exports = { handleUploadProfile };