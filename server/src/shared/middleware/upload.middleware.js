const multer = require('multer');
const path = require('path');
const { ValidationError, AppError } = require('../errors/app-error');

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB per report image
const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per avatar image
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const MAX_CONCURRENT_UPLOADS = 5;
let activeUploads = 0;

/**
 * Validate actual binary content of an image buffer using file signatures (magic bytes).
 * Ensures that the uploaded file is legitimately a JPEG, PNG, or WebP image,
 * regardless of file extension or client-reported MIME type.
 *
 * @param {Buffer} buffer
 * @returns {'image/jpeg' | 'image/png' | 'image/webp' | null}
 */
function validateImageMagicBytes(buffer) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG / JPG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF (bytes 0-3) + WEBP (bytes 8-11)
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

const storage = multer.memoryStorage();

function fileFilter(req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (!ALLOWED_EXTENSIONS.includes(ext) || !ALLOWED_MIME_TYPES.includes(mime)) {
    return cb(new ValidationError('Only JPEG, JPG, PNG, and WebP images are allowed'));
  }
  cb(null, true);
}

function createImageUploadMiddleware({
  fieldName,
  maxSizeBytes,
  sizeLimitMessage,
  requireFile = false
}) {
  const uploader = multer({
    storage,
    limits: {
      fileSize: maxSizeBytes
    },
    fileFilter
  });

  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      if (requireFile) {
        return next(new ValidationError('Please select an image file to upload'));
      }
      return next();
    }

    if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
      return next(
        new AppError('Server is currently processing maximum concurrent uploads. Please try again in a few moments.', 429)
      );
    }

    activeUploads++;
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        activeUploads = Math.max(0, activeUploads - 1);
      }
    };

    res.on('finish', release);
    res.on('close', release);

    uploader.single(fieldName)(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return next(new ValidationError(sizeLimitMessage));
          }
          return next(new ValidationError(`Upload error: ${err.message}`));
        }
        return next(err);
      }

      if (requireFile && !req.file) {
        return next(new ValidationError('Please select an image file to upload'));
      }

      // Validate true binary content if a file was uploaded
      if (req.file) {
        const detectedType = validateImageMagicBytes(req.file.buffer);
        if (!detectedType) {
          return next(
            new ValidationError(
              'Invalid image content. The uploaded file is corrupted or not a valid image format'
            )
          );
        }
      }

      next();
    });
  };
}

/**
 * Express middleware to handle optional single report photo upload via Multer memory storage.
 * Seamlessly passes through application/json requests for backward compatibility.
 */
const handlePhotoUpload = createImageUploadMiddleware({
  fieldName: 'photo',
  maxSizeBytes: MAX_FILE_SIZE_BYTES,
  sizeLimitMessage: 'File size exceeds the 15 MB limit',
  requireFile: false
});

/**
 * Express middleware to handle required single avatar upload (5 MB max) via Multer memory storage.
 */
const handleAvatarUpload = createImageUploadMiddleware({
  fieldName: 'avatar',
  maxSizeBytes: MAX_AVATAR_SIZE_BYTES,
  sizeLimitMessage: 'Avatar file size exceeds the 5 MB limit',
  requireFile: true
});

/**
 * Express middleware to handle required single resolution evidence upload (15 MB max).
 */
const handleEvidenceUpload = createImageUploadMiddleware({
  fieldName: 'evidence',
  maxSizeBytes: MAX_FILE_SIZE_BYTES,
  sizeLimitMessage: 'Evidence file size exceeds the 15 MB limit',
  requireFile: true
});

/**
 * Middleware to normalize and parse multipart form fields (e.g. JSON location string).
 */
function parseMultipartBody(req, res, next) {
  if (typeof req.body.location === 'string') {
    try {
      req.body.location = JSON.parse(req.body.location);
    } catch {
      // Keep as string; Zod validation will handle the schema error
    }
  }

  if (req.body.location && typeof req.body.location === 'object') {
    if (typeof req.body.location.latitude === 'string' && req.body.location.latitude.trim() !== '') {
      const parsedLat = parseFloat(req.body.location.latitude);
      req.body.location.latitude = isNaN(parsedLat) ? req.body.location.latitude : parsedLat;
    }
    if (typeof req.body.location.longitude === 'string' && req.body.location.longitude.trim() !== '') {
      const parsedLng = parseFloat(req.body.location.longitude);
      req.body.location.longitude = isNaN(parsedLng) ? req.body.location.longitude : parsedLng;
    }
  }

  next();
}

module.exports = {
  handlePhotoUpload,
  handleAvatarUpload,
  handleEvidenceUpload,
  parseMultipartBody,
  validateImageMagicBytes,
  MAX_FILE_SIZE_BYTES,
  MAX_AVATAR_SIZE_BYTES,
  MAX_CONCURRENT_UPLOADS,
  getActiveUploads: () => activeUploads,
  resetActiveUploads: () => { activeUploads = 0; }
};
