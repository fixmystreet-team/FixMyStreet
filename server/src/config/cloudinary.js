const cloudinary = require('cloudinary').v2;
const stream = require('stream');
const env = require('./env');
const { AppError } = require('../shared/errors/app-error');

// Configure Cloudinary credentials exclusively from environment configuration
cloudinary.config({
  cloud_name: env.cloudinary.cloudName,
  api_key: env.cloudinary.apiKey,
  api_secret: env.cloudinary.apiSecret,
  secure: true
});

/**
 * Upload an image buffer to Cloudinary using an upload stream.
 * Stored in dedicated 'fixmystreet/reports' folder with server-side authentication.
 *
 * @param {Buffer} buffer - File buffer from Multer memory storage
 * @param {Object} [options] - Additional Cloudinary upload options
 * @returns {Promise<{ secure_url: string, public_id: string }>}
 */
function uploadImageStream(buffer, options = {}) {
  return new Promise((resolve, reject) => {
    if (!buffer || !Buffer.isBuffer(buffer)) {
      return reject(new AppError('No image buffer provided for upload', 400));
    }

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: 'fixmystreet/reports',
        resource_type: 'image',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
        ...options
      },
      (error, result) => {
        if (error) {
          return reject(
            new AppError(
              `Cloudinary upload failed: ${error.message || 'Service unavailable'}`,
              502
            )
          );
        }
        resolve({
          secure_url: result.secure_url,
          public_id: result.public_id
        });
      }
    );

    const readable = new stream.Readable();
    readable.push(buffer);
    readable.push(null);
    readable.pipe(uploadStream);
  });
}

/**
 * Delete an uploaded asset from Cloudinary by its public ID.
 *
 * @param {string} publicId - Cloudinary public ID of the asset
 * @returns {Promise<any>}
 */
async function deleteImage(publicId) {
  if (!publicId) return null;
  try {
    return await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch (err) {
    console.error(`[Cloudinary] Asset cleanup error for ${publicId}:`, err.message);
    return null;
  }
}

module.exports = {
  cloudinary,
  uploadImageStream,
  deleteImage
};
