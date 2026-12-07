const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UPLOAD_ROOT = path.resolve(__dirname, '../../../uploads/employee-docs');

const MIME_TO_EXT = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};

function ensureUploadRoot() {
  if (!fs.existsSync(UPLOAD_ROOT)) {
    fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
  }
}

function resolveSafePath(storageKey) {
  if (!storageKey || typeof storageKey !== 'string') {
    throw new Error('Invalid document storage key');
  }
  const safeBase = path.basename(storageKey);
  const resolved = path.resolve(UPLOAD_ROOT, safeBase);
  if (!resolved.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Path traversal attempt blocked');
  }
  return resolved;
}

async function saveDocumentBuffer(buffer, mimeType) {
  ensureUploadRoot();
  const ext = MIME_TO_EXT[mimeType] || '.bin';
  const storageKey = `${crypto.randomBytes(16).toString('hex')}${ext}`;
  const filePath = resolveSafePath(storageKey);
  await fs.promises.writeFile(filePath, buffer);
  return storageKey;
}

async function readDocumentBuffer(storageKey) {
  const filePath = resolveSafePath(storageKey);
  return fs.promises.readFile(filePath);
}

async function deleteDocumentFile(storageKey) {
  if (!storageKey) return;
  try {
    const filePath = resolveSafePath(storageKey);
    if (fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath);
    }
  } catch (err) {
    console.error(`[DocumentStorage] Failed to delete file ${storageKey}:`, err.message);
  }
}

module.exports = {
  UPLOAD_ROOT,
  saveDocumentBuffer,
  readDocumentBuffer,
  deleteDocumentFile
};
