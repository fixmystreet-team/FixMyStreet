const dotenv = require('dotenv');
const path = require('path');

// Load environment variables from .env file if available
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const jwtSecret = process.env.JWT_SECRET;

// In production, strictly enforce strong, unique secret without fallbacks
if (isProduction) {
  if (!jwtSecret || jwtSecret.length < 32 || jwtSecret === 'dev_jwt_secret_change_in_production_key_32_chars') {
    throw new Error(
      '[FATAL SECURITY CONFIGURATION] In production, JWT_SECRET must be explicitly defined and at least 32 characters long.'
    );
  }
}

const env = {
  nodeEnv,
  port: parseInt(process.env.PORT, 10) || 5000,
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/fixmystreet',
  jwtSecret: jwtSecret || 'dev_jwt_secret_change_in_production_key_32_chars',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || ''
  }
};

module.exports = env;
