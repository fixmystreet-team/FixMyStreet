const seedDatabase = require('./seed');
const { User } = require('../modules/users/user.model');
const { Department } = require('../modules/departments/department.model');
const {
  DepartmentEmployeeApplication
} = require('../modules/employee-applications/employee-application.model');
const { IssueReport } = require('../modules/reports/report.model');
const { Notification } = require('../modules/notifications/notification.model');
const db = require('./db');

jest.mock('./db', () => ({
  connectDatabase: jest.fn().mockResolvedValue(true),
  disconnectDatabase: jest.fn().mockResolvedValue(true)
}));

describe('Database Seeder Production Guard Suite', () => {
  const originalEnv = process.env.NODE_ENV;
  const originalAllowSeed = process.env.ALLOW_PRODUCTION_SEED;

  let spyUserDeleteMany;
  let spyDeptDeleteMany;
  let spyReportDeleteMany;
  let spyNotifDeleteMany;

  beforeEach(() => {
    jest.clearAllMocks();
    spyUserDeleteMany = jest.spyOn(User, 'deleteMany').mockResolvedValue({});
    spyDeptDeleteMany = jest.spyOn(Department, 'deleteMany').mockResolvedValue({});
    jest.spyOn(DepartmentEmployeeApplication, 'deleteMany').mockResolvedValue({});
    spyReportDeleteMany = jest.spyOn(IssueReport, 'deleteMany').mockResolvedValue({});
    spyNotifDeleteMany = jest.spyOn(Notification, 'deleteMany').mockResolvedValue({});
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    process.env.ALLOW_PRODUCTION_SEED = originalAllowSeed;
    jest.restoreAllMocks();
  });

  test('1. Refuses to run in production and throws immediately before any DB call', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_PRODUCTION_SEED;

    await expect(seedDatabase()).rejects.toThrow(
      /Database seeding is permanently disabled in production environments/i
    );

    // Verify ZERO database connections or deletions occurred
    expect(db.connectDatabase).not.toHaveBeenCalled();
    expect(spyUserDeleteMany).not.toHaveBeenCalled();
    expect(spyDeptDeleteMany).not.toHaveBeenCalled();
    expect(spyReportDeleteMany).not.toHaveBeenCalled();
    expect(spyNotifDeleteMany).not.toHaveBeenCalled();
  });

  test('2. Refuses to run in production even if legacy ALLOW_PRODUCTION_SEED is set to true', async () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_PRODUCTION_SEED = 'true';

    await expect(seedDatabase()).rejects.toThrow(
      /Database seeding is permanently disabled in production environments/i
    );

    // Proves hard guard prevents destructive execution regardless of environment overrides
    expect(db.connectDatabase).not.toHaveBeenCalled();
    expect(spyUserDeleteMany).not.toHaveBeenCalled();
    expect(spyDeptDeleteMany).not.toHaveBeenCalled();
    expect(spyReportDeleteMany).not.toHaveBeenCalled();
    expect(spyNotifDeleteMany).not.toHaveBeenCalled();
  });

  test('3. Allows seeding in development environment', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.ALLOW_PRODUCTION_SEED;

    jest.spyOn(Department, 'insertMany').mockResolvedValue([
      { _id: 'dept1' }, { _id: 'dept2' }, { _id: 'dept3' }, { _id: 'dept4' }
    ]);
    jest.spyOn(User, 'create').mockResolvedValue({ _id: 'user1', name: 'Demo', email: 'd@x.com', phone: '1234567890', employeeId: 'E1', designation: 'Staff' });
    jest.spyOn(DepartmentEmployeeApplication, 'create').mockResolvedValue([]);
    jest.spyOn(IssueReport, 'create').mockResolvedValue({ _id: 'rep1', title: 'Test' });
    jest.spyOn(Notification, 'create').mockResolvedValue({});

    await expect(seedDatabase()).resolves.not.toThrow();

    expect(db.connectDatabase).toHaveBeenCalled();
    expect(spyUserDeleteMany).toHaveBeenCalled();
  });
});
