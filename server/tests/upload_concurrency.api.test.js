const express = require('express');
const request = require('supertest');
const {
  handlePhotoUpload,
  getActiveUploads,
  resetActiveUploads,
  MAX_CONCURRENT_UPLOADS
} = require('../src/shared/middleware/upload.middleware');
const errorHandler = require('../src/shared/middleware/error.middleware');
const { AppError } = require('../src/shared/errors/app-error');

describe('Upload Concurrency Lifecycle & Memory Safeguard Suite', () => {
  let app;
  const validJpegBuffer = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01
  ]);

  beforeEach(() => {
    resetActiveUploads();
    app = express();

    // Route that simulates a delayed processing handler (e.g. Cloudinary stream + DB save)
    app.post(
      '/test-upload-slow',
      handlePhotoUpload,
      (req, res) => {
        // Hold connection open until client triggers release
        setTimeout(() => {
          res.status(201).json({ success: true, message: 'Upload processed' });
        }, 50);
      }
    );

    // Route that simulates successful upload
    app.post(
      '/test-upload-success',
      handlePhotoUpload,
      (req, res) => {
        res.status(201).json({ success: true, uploaded: !!req.file });
      }
    );

    // Route that simulates Cloudinary failure (502)
    app.post(
      '/test-upload-cloudinary-fail',
      handlePhotoUpload,
      (req, res, next) => {
        next(new AppError('Cloudinary upload stream failed', 502));
      }
    );

    // Route that simulates Database save failure (500)
    app.post(
      '/test-upload-db-fail',
      handlePhotoUpload,
      (req, res, next) => {
        next(new Error('MongoDB write conflict'));
      }
    );

    app.use(errorHandler);
  });

  afterEach(() => {
    resetActiveUploads();
  });

  test('1. Five simultaneous uploads occupy all 5 slots and sixth receives HTTP 429', () => {
    expect(getActiveUploads()).toBe(0);

    const finishCallbacks = [];
    const makeMockReqRes = () => {
      const req = {
        headers: { 'content-type': 'multipart/form-data; boundary=---boundary' }
      };
      const res = {
        on: (event, cb) => {
          if (event === 'finish') finishCallbacks.push(cb);
        }
      };
      return { req, res };
    };

    // Dispatch 5 concurrent uploads
    for (let i = 0; i < MAX_CONCURRENT_UPLOADS; i++) {
      const { req, res } = makeMockReqRes();
      let nextCalled = false;
      handlePhotoUpload(req, res, () => { nextCalled = true; });
    }

    expect(getActiveUploads()).toBe(5);

    // 6th concurrent upload attempts to enter and is rejected with HTTP 429
    const { req: req6, res: res6 } = makeMockReqRes();
    let rejectedError = null;
    handlePhotoUpload(req6, res6, (err) => {
      rejectedError = err;
    });

    expect(rejectedError).toBeDefined();
    expect(rejectedError.statusCode).toBe(429);
    expect(rejectedError.message).toMatch(/maximum concurrent uploads/i);
    expect(getActiveUploads()).toBe(5);

    // Release all 5 active uploads (simulating responses finishing)
    finishCallbacks.forEach((cb) => cb());
    expect(getActiveUploads()).toBe(0);

    // Subsequent upload now succeeds in taking an available slot
    const { req: reqAfter, res: resAfter } = makeMockReqRes();
    handlePhotoUpload(reqAfter, resAfter, () => {});
    expect(getActiveUploads()).toBe(1);

    // Release the last one
    finishCallbacks[finishCallbacks.length - 1]();
    expect(getActiveUploads()).toBe(0);
  });

  test('2. Successful requests release their concurrency slot', async () => {
    const res = await request(app)
      .post('/test-upload-success')
      .attach('photo', validJpegBuffer, 'valid.jpg');

    expect(res.status).toBe(201);
    expect(getActiveUploads()).toBe(0);
  });

  test('3. Invalid file format / magic-byte failures release concurrency slot', async () => {
    const fakeBuffer = Buffer.from('NOT_AN_IMAGE_FILE_JUST_PLAINTEXT');
    const res = await request(app)
      .post('/test-upload-success')
      .attach('photo', fakeBuffer, 'spoofed.jpg');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(getActiveUploads()).toBe(0);
  });

  test('4. Cloudinary failures release concurrency slot', async () => {
    const res = await request(app)
      .post('/test-upload-cloudinary-fail')
      .attach('photo', validJpegBuffer, 'photo.jpg');

    expect(res.status).toBe(502);
    expect(getActiveUploads()).toBe(0);
  });

  test('5. Database failures release concurrency slot', async () => {
    const res = await request(app)
      .post('/test-upload-db-fail')
      .attach('photo', validJpegBuffer, 'photo.jpg');

    expect(res.status).toBe(500);
    expect(getActiveUploads()).toBe(0);
  });

  test('6. Aborted client requests emit close and release slot', () => {
    // Direct test of middleware listener on mock req/res
    const req = {
      headers: { 'content-type': 'multipart/form-data; boundary=---test' }
    };
    let closeListener;
    const res = {
      on: (event, handler) => {
        if (event === 'close') closeListener = handler;
      }
    };

    handlePhotoUpload(req, res, () => {});
    expect(getActiveUploads()).toBe(1);

    // Simulate client network disconnect / abort
    expect(typeof closeListener).toBe('function');
    closeListener();
    expect(getActiveUploads()).toBe(0);
  });
});
