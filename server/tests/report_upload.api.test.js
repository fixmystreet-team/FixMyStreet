const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

// Mock Cloudinary module before loading app
jest.mock('../src/config/cloudinary', () => ({
  cloudinary: {
    config: jest.fn(),
    uploader: {
      upload_stream: jest.fn(),
      destroy: jest.fn()
    }
  },
  uploadImageStream: jest.fn(),
  deleteImage: jest.fn()
}));

const app = require('../src/app');
const cloudinaryService = require('../src/config/cloudinary');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport } = require('../src/modules/reports/report.model');

describe('Image Upload & Cloudinary Integration — API Tests', () => {
  let mongoServer;
  let citizenToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  }, 60000);

  beforeEach(async () => {
    await User.deleteMany({});
    await IssueReport.deleteMany({});
    jest.clearAllMocks();

    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Test Citizen',
      email: 'citizen_upload@example.com',
      password: 'password123',
      role: UserRoles.CITIZEN
    });
    citizenToken = regRes.body.data.token;
  });

  test('1. Report creation without image succeeds via multipart and JSON', async () => {
    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Pothole without image')
      .field('description', 'Pothole on 5th Street without photo')
      .field('category', 'POTHOLE')
      .field('location', JSON.stringify({ address: '5th Street' }));

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.report.photoUrl).toBeNull();
    expect(res.body.data.report.photoPublicId).toBeNull();
  });

  test('2. Valid JPEG upload uploads to Cloudinary and returns 201', async () => {
    cloudinaryService.uploadImageStream.mockResolvedValueOnce({
      secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/fixmystreet/reports/sample-jpeg.jpg',
      public_id: 'fixmystreet/reports/sample-jpeg'
    });

    const validJpegBuffer = Buffer.from([
      0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48
    ]);

    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Deep Pothole with photo')
      .field('description', 'Large road defect with JPG evidence')
      .field('category', 'POTHOLE')
      .field('location', JSON.stringify({ address: 'Main Road 4' }))
      .attach('photo', validJpegBuffer, 'defect.jpg');

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(cloudinaryService.uploadImageStream).toHaveBeenCalledTimes(1);
    expect(res.body.data.report.photoUrl).toContain('res.cloudinary.com');
    expect(res.body.data.report.photoPublicId).toBe('fixmystreet/reports/sample-jpeg');
  });

  test('3. Valid PNG and WebP uploads succeed', async () => {
    cloudinaryService.uploadImageStream.mockResolvedValue({
      secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/fixmystreet/reports/sample.png',
      public_id: 'fixmystreet/reports/sample'
    });

    // Valid PNG signature
    const validPngBuffer = Buffer.from([
      0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52
    ]);

    const resPng = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Garbage dumping site')
      .field('description', 'Waste heap on street corner')
      .field('category', 'GARBAGE')
      .field('location', JSON.stringify({ address: 'Sector 9' }))
      .attach('photo', validPngBuffer, 'waste.png');

    expect(resPng.status).toBe(201);

    // Valid WebP signature
    const validWebPBuffer = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20
    ]);

    const resWebp = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Broken Streetlight')
      .field('description', 'Streetlight fixture hanging loose')
      .field('category', 'STREETLIGHT')
      .field('location', JSON.stringify({ address: 'Park Street' }))
      .attach('photo', validWebPBuffer, 'light.webp');

    expect(resWebp.status).toBe(201);
  });

  test('4. Files larger than 15 MB are rejected with HTTP 400', async () => {
    // 15 MB + 1 KB buffer
    const oversizedBuffer = Buffer.alloc(15 * 1024 * 1024 + 1024);

    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Oversized photo report')
      .field('description', 'This photo exceeds the maximum allowed file size')
      .field('category', 'POTHOLE')
      .field('location', JSON.stringify({ address: 'Main Road' }))
      .attach('photo', oversizedBuffer, 'huge.jpg');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/15 MB/i);
    expect(cloudinaryService.uploadImageStream).not.toHaveBeenCalled();
  });

  test('5. Unsupported file types (e.g. PDF or TXT) are rejected with HTTP 400', async () => {
    const textBuffer = Buffer.from('Just plain text content');

    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Text document attached')
      .field('description', 'Attempting to attach text instead of image')
      .field('category', 'POTHOLE')
      .field('location', JSON.stringify({ address: 'Main Road' }))
      .attach('photo', textBuffer, 'report.txt');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/Only JPEG, JPG, PNG, and WebP images are allowed/i);
  });

  test('6. Invalid image content (spoofed extension) is rejected with HTTP 400', async () => {
    // Text content masquerading as a JPEG
    const spoofedBuffer = Buffer.from('This is a text file renamed with .jpg extension');

    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Spoofed image report')
      .field('description', 'Invalid binary content inside fake.jpg')
      .field('category', 'POTHOLE')
      .field('location', JSON.stringify({ address: 'Main Road' }))
      .attach('photo', spoofedBuffer, 'fake.jpg');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/Invalid image content/i);
  });

  test('7. Cloudinary upload failure returns 502 and does not create report', async () => {
    cloudinaryService.uploadImageStream.mockRejectedValueOnce(
      new Error('Cloudinary API connection timed out')
    );

    const validJpeg = Buffer.from([
      0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48
    ]);

    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Water Leakage Report')
      .field('description', 'Pipe leakage causing flooding')
      .field('category', 'WATER_LEAKAGE')
      .field('location', JSON.stringify({ address: 'Lane 3' }))
      .attach('photo', validJpeg, 'leak.jpg');

    expect(res.status).toBe(502);
    expect(res.body.success).toBe(false);

    // Verify database has no orphaned report
    const count = await IssueReport.countDocuments({ title: 'Water Leakage Report' });
    expect(count).toBe(0);
  });

  test('8. Database save failure triggers Cloudinary asset deletion cleanup', async () => {
    cloudinaryService.uploadImageStream.mockResolvedValueOnce({
      secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/fixmystreet/reports/orphan-photo.jpg',
      public_id: 'fixmystreet/reports/orphan-photo'
    });
    cloudinaryService.deleteImage.mockResolvedValueOnce({ result: 'ok' });

    // Spy on IssueReport.prototype.save to force a DB failure
    const saveSpy = jest.spyOn(IssueReport.prototype, 'save').mockRejectedValueOnce(
      new Error('Simulated Database Write Failure')
    );

    const validJpeg = Buffer.from([
      0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48
    ]);

    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Failing DB Report')
      .field('description', 'This report will fail to save in the database')
      .field('category', 'POTHOLE')
      .field('location', JSON.stringify({ address: 'Highway 5' }))
      .attach('photo', validJpeg, 'photo.jpg');

    expect(res.status).toBe(500);
    expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('fixmystreet/reports/orphan-photo');

    saveSpy.mockRestore();
  });

  test('9. Existing external image URLs are preserved and accepted', async () => {
    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({
        title: 'Seeded external image report',
        description: 'Report using unsplash image URL',
        category: 'POTHOLE',
        location: { address: 'Cross Street 2' },
        photoUrl: 'https://images.unsplash.com/photo-1515162816999'
      });

    expect(res.status).toBe(201);
    expect(res.body.data.report.photoUrl).toBe('https://images.unsplash.com/photo-1515162816999');
  });

  test('10. Direct Cloudinary URLs cannot be submitted directly via body', async () => {
    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({
        title: 'Bypass attempt report',
        description: 'Attempting to inject arbitrary Cloudinary URL directly',
        category: 'POTHOLE',
        location: { address: 'Cross Street 2' },
        photoUrl: 'https://res.cloudinary.com/attacker/image/upload/v1/malicious.jpg'
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
