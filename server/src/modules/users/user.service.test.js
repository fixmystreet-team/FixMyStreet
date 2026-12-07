const { UserService } = require('./user.service');

describe('UserService — Unit Tests (Cloudinary DB Failure Cleanup)', () => {
  test('uploadAvatar cleans up newly uploaded Cloudinary asset when database save fails', async () => {
    const mockUser = {
      _id: 'user_123',
      avatarUrl: 'https://res.cloudinary.com/demo/old.jpg',
      avatarPublicId: 'fixmystreet/avatars/old_id',
      toJSON: jest.fn()
    };
    const mockRepo = {
      findById: jest.fn().mockResolvedValue(mockUser),
      save: jest.fn().mockRejectedValue(new Error('MongoDB write failure'))
    };
    const mockCloud = {
      uploadImageStream: jest.fn().mockResolvedValue({
        secure_url: 'https://res.cloudinary.com/demo/new.jpg',
        public_id: 'fixmystreet/avatars/new_orphan_id'
      }),
      deleteImage: jest.fn().mockResolvedValue({ result: 'ok' })
    };

    const service = new UserService(mockRepo, mockCloud);

    await expect(
      service.uploadAvatar('user_123', { buffer: Buffer.from([0xff, 0xd8, 0xff]) })
    ).rejects.toThrow('MongoDB write failure');

    expect(mockCloud.deleteImage).toHaveBeenCalledTimes(1);
    expect(mockCloud.deleteImage).toHaveBeenCalledWith('fixmystreet/avatars/new_orphan_id');
  });
});
