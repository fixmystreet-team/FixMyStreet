const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const app = require('../src/app');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { Notification } = require('../src/modules/notifications/notification.model');
const notificationService = require('../src/modules/notifications/notification.service');
const cloudinaryService = require('../src/config/cloudinary');
const authService = require('../src/modules/auth/auth.service');

jest.mock('../src/config/cloudinary', () => ({
  cloudinary: {},
  uploadImageStream: jest.fn(),
  deleteImage: jest.fn().mockResolvedValue({ result: 'ok' })
}));

describe('User Profile, Avatar & Password Management — API Integration Tests', () => {
  let mongoServer;
  let citizenToken;
  let citizenUser;
  let otherCitizenToken;
  let otherCitizenUser;
  let adminToken;
  let adminUser;

  const validJpegBuffer = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01
  ]);
  const validPngBuffer = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d
  ]);

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  }, 60000);

  beforeEach(async () => {
    jest.clearAllMocks();
    await User.deleteMany({});
    await Notification.deleteMany({});

    const resCit = await request(app).post('/api/v1/auth/register').send({
      name: 'Ramesh Patel',
      email: 'ramesh@example.com',
      password: 'Password123!'
    });
    citizenToken = resCit.body.data.token;
    citizenUser = resCit.body.data.user;

    const resOther = await request(app).post('/api/v1/auth/register').send({
      name: 'Other Citizen',
      email: 'other@example.com',
      password: 'Password123!'
    });
    otherCitizenToken = resOther.body.data.token;
    otherCitizenUser = resOther.body.data.user;

    // Seed an Admin directly (public registration never creates ADMIN)
    const regAdmin = await authService.registerUser({
      name: 'Admin Officer',
      email: 'admin@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(regAdmin.user._id, { role: UserRoles.ADMIN });
    const adminDoc = await User.findById(regAdmin.user._id);
    adminUser = adminDoc.toJSON();
    adminToken = authService.generateToken(adminDoc);
  });

  // ==========================================
  // 1. PROFILE RETRIEVAL & PERSONAL INFO UPDATE
  // ==========================================
  describe('Profile Retrieval & Update', () => {
    test('GET /api/v1/users/me and /api/users/me return authenticated user profile without password', async () => {
      const resV1 = await request(app)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(resV1.status).toBe(200);
      expect(resV1.body.data.user).toMatchObject({
        name: 'Ramesh Patel',
        email: 'ramesh@example.com',
        role: 'CITIZEN'
      });
      expect(resV1.body.data.user).not.toHaveProperty('password');
      expect(resV1.body.data.user).not.toHaveProperty('tokenVersion');
      expect(resV1.body.data.user).not.toHaveProperty('avatarPublicId');

      const resAlias = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(resAlias.status).toBe(200);
      expect(resAlias.body.data.user.role).toBe('ADMIN');
    });

    test('GET /api/v1/users/me rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/v1/users/me');
      expect(res.status).toBe(401);
    });

    test('PATCH /api/v1/users/me updates name, phone, and notification preferences', async () => {
      const res = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          name: 'Ramesh K. Patel',
          phone: '+91 98765 43210',
          preferences: { inAppNotifications: false }
        });

      expect(res.status).toBe(200);
      expect(res.body.data.user.name).toBe('Ramesh K. Patel');
      expect(res.body.data.user.phone).toBe('+91 98765 43210');
      expect(res.body.data.user.preferences.inAppNotifications).toBe(false);

      // Verify preference actually controls in-app notification creation
      const createdNotif = await notificationService.notifyCitizen({
        recipientId: citizenUser._id,
        reportId: new mongoose.Types.ObjectId(),
        event: 'REPORT_VERIFIED',
        title: 'Should be skipped',
        message: 'Disabled by preference'
      });
      expect(createdNotif).toBeNull();
    });

    test('PATCH /api/v1/users/me rejects role escalation and email modification', async () => {
      const roleRes = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ name: 'Hacker', role: 'ADMIN' });

      expect(roleRes.status).toBe(400);

      const emailRes = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ email: 'newemail@example.com' });

      expect(emailRes.status).toBe(400);

      const dbUser = await User.findById(citizenUser._id);
      expect(dbUser.role).toBe('CITIZEN');
      expect(dbUser.email).toBe('ramesh@example.com');
    });

    test('PATCH /api/v1/users/me rejects invalid name or malformed phone number', async () => {
      const badName = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ name: 'A' });
      expect(badName.status).toBe(400);

      const badPhone = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ phone: 'abc-not-a-phone' });
      expect(badPhone.status).toBe(400);
    });
  });

  // ==========================================
  // 2. AVATAR UPLOAD, REPLACEMENT & REMOVAL
  // ==========================================
  describe('Avatar Management & Cloudinary Integration', () => {
    test('POST /api/v1/users/me/avatar uploads valid JPEG to fixmystreet/avatars and hides avatarPublicId', async () => {
      cloudinaryService.uploadImageStream.mockResolvedValue({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/fixmystreet/avatars/user1.jpg',
        public_id: 'fixmystreet/avatars/user1'
      });

      const res = await request(app)
        .post('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${citizenToken}`)
        .attach('avatar', validJpegBuffer, 'avatar.jpg');

      expect(res.status).toBe(200);
      expect(cloudinaryService.uploadImageStream).toHaveBeenCalledWith(
        expect.any(Buffer),
        { folder: 'fixmystreet/avatars' }
      );
      expect(res.body.data.user.avatarUrl).toBe(
        'https://res.cloudinary.com/demo/image/upload/v1/fixmystreet/avatars/user1.jpg'
      );
      expect(res.body.data.user).not.toHaveProperty('avatarPublicId');

      const dbUser = await User.findById(citizenUser._id);
      expect(dbUser.avatarPublicId).toBe('fixmystreet/avatars/user1');
    });

    test('POST /api/v1/users/me/avatar replaces existing avatar and deletes previous Cloudinary asset', async () => {
      await User.findByIdAndUpdate(citizenUser._id, {
        avatarUrl: 'https://res.cloudinary.com/demo/image/upload/old.jpg',
        avatarPublicId: 'fixmystreet/avatars/old_id'
      });

      cloudinaryService.uploadImageStream.mockResolvedValue({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/new.png',
        public_id: 'fixmystreet/avatars/new_id'
      });

      const res = await request(app)
        .post('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${citizenToken}`)
        .attach('avatar', validPngBuffer, 'avatar.png');

      expect(res.status).toBe(200);
      expect(res.body.data.user.avatarUrl).toBe('https://res.cloudinary.com/demo/image/upload/new.png');
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('fixmystreet/avatars/old_id');
    });

    test('POST /api/v1/users/me/avatar rejects unsupported file types and spoofed magic bytes with 400', async () => {
      const pdfRes = await request(app)
        .post('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${citizenToken}`)
        .attach('avatar', Buffer.from('%PDF-1.4 fake'), 'doc.pdf');

      expect(pdfRes.status).toBe(400);
      expect(cloudinaryService.uploadImageStream).not.toHaveBeenCalled();

      const spoofRes = await request(app)
        .post('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${citizenToken}`)
        .attach('avatar', Buffer.from('PLAINTEXT_SPOOFED_CONTENT'), 'fake.jpg');

      expect(spoofRes.status).toBe(400);
      expect(cloudinaryService.uploadImageStream).not.toHaveBeenCalled();
    });

    test('POST /api/v1/users/me/avatar rejects files larger than 5 MB with 400', async () => {
      const oversized = Buffer.concat([validJpegBuffer, Buffer.alloc(5 * 1024 * 1024 + 1024)]);
      const res = await request(app)
        .post('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${citizenToken}`)
        .attach('avatar', oversized, 'huge.jpg');

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/5 MB/i);
      expect(cloudinaryService.uploadImageStream).not.toHaveBeenCalled();
    });

    test('POST /api/v1/users/me/avatar handles Cloudinary failure with 502 and leaves DB unchanged', async () => {
      cloudinaryService.uploadImageStream.mockRejectedValue(new Error('Cloudinary unreachable'));

      const res = await request(app)
        .post('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${citizenToken}`)
        .attach('avatar', validJpegBuffer, 'avatar.jpg');

      expect(res.status).toBe(502);
      const dbUser = await User.findById(citizenUser._id);
      expect(dbUser.avatarUrl).toBeNull();
    });

    test('DELETE /api/v1/users/me/avatar removes avatar and deletes Cloudinary asset', async () => {
      await User.findByIdAndUpdate(citizenUser._id, {
        avatarUrl: 'https://res.cloudinary.com/demo/image/upload/to_delete.jpg',
        avatarPublicId: 'fixmystreet/avatars/to_delete'
      });

      const res = await request(app)
        .delete('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.user.avatarUrl).toBeNull();
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('fixmystreet/avatars/to_delete');
    });

    test('User B updating avatar only affects User B and never modifies User A', async () => {
      await User.findByIdAndUpdate(citizenUser._id, {
        avatarUrl: 'https://res.cloudinary.com/demo/image/upload/userA.jpg',
        avatarPublicId: 'fixmystreet/avatars/userA'
      });

      cloudinaryService.uploadImageStream.mockResolvedValue({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/userB.jpg',
        public_id: 'fixmystreet/avatars/userB'
      });

      await request(app)
        .post('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${otherCitizenToken}`)
        .attach('avatar', validJpegBuffer, 'userB.jpg');

      const userA = await User.findById(citizenUser._id);
      const userB = await User.findById(otherCitizenUser._id);
      expect(userA.avatarUrl).toBe('https://res.cloudinary.com/demo/image/upload/userA.jpg');
      expect(userB.avatarUrl).toBe('https://res.cloudinary.com/demo/image/upload/userB.jpg');
    });
  });

  // ==========================================
  // 3. SECURE PASSWORD CHANGE & SESSION INVALIDATION
  // ==========================================
  describe('Change Password & Session Invalidation', () => {
    test('PATCH /api/v1/users/me/password updates password, invalidates old tokens, and allows login with new password', async () => {
      const oldToken = citizenToken;

      const res = await request(app)
        .patch('/api/v1/users/me/password')
        .set('Authorization', `Bearer ${oldToken}`)
        .send({
          currentPassword: 'Password123!',
          newPassword: 'NewStrongPassword456!',
          confirmNewPassword: 'NewStrongPassword456!'
        });

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveProperty('token');
      expect(res.body.data.user).not.toHaveProperty('password');

      const newToken = res.body.data.token;

      // Old JWT issued before password change is immediately rejected
      const oldTokenCheck = await request(app)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${oldToken}`);
      expect(oldTokenCheck.status).toBe(401);

      // Fresh JWT issued after password change works
      const newTokenCheck = await request(app)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${newToken}`);
      expect(newTokenCheck.status).toBe(200);

      // Old password fails login
      const oldLoginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'ramesh@example.com', password: 'Password123!' });
      expect(oldLoginRes.status).toBe(401);

      // New password succeeds login
      const newLoginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'ramesh@example.com', password: 'NewStrongPassword456!' });
      expect(newLoginRes.status).toBe(200);
    });

    test('PATCH /api/v1/users/me/password rejects incorrect current password, weak password, and mismatched confirmation', async () => {
      const wrongCurrent = await request(app)
        .patch('/api/v1/users/me/password')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          currentPassword: 'WrongPassword!',
          newPassword: 'NewStrongPassword456!',
          confirmNewPassword: 'NewStrongPassword456!'
        });
      expect(wrongCurrent.status).toBe(400);

      const weakNew = await request(app)
        .patch('/api/v1/users/me/password')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          currentPassword: 'Password123!',
          newPassword: 'short',
          confirmNewPassword: 'short'
        });
      expect(weakNew.status).toBe(400);

      const mismatch = await request(app)
        .patch('/api/v1/users/me/password')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          currentPassword: 'Password123!',
          newPassword: 'NewStrongPassword456!',
          confirmNewPassword: 'DifferentPassword789!'
        });
      expect(mismatch.status).toBe(400);
    });
  });
});
