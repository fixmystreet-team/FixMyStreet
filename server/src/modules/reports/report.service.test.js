const { ReportService } = require('./report.service');
const { ReportStatus } = require('./report.workflow');
const { ForbiddenError, ValidationError, NotFoundError } = require('../../shared/errors/app-error');

describe('ReportService — Unit Tests for Business Rules 1 to 5', () => {
  let reportService;
  let mockRepo;
  let mockDeptService;
  let mockNotifService;

  beforeEach(() => {
    mockRepo = {
      createReport: jest.fn(),
      findById: jest.fn(),
      findByCitizenId: jest.fn(),
      findAllReports: jest.fn(),
      saveReport: jest.fn()
    };
    mockDeptService = {
      getDepartmentById: jest.fn()
    };
    mockNotifService = {
      notifyCitizen: jest.fn()
    };
    reportService = new ReportService(mockRepo, mockDeptService, mockNotifService);
  });

  // Rule 1: Citizens can access only their own reports
  test('Rule 1: citizen_can_access_own_report_details', async () => {
    // Arrange
    const citizenUser = { id: 'citizen_123', role: 'CITIZEN' };
    const report = {
      _id: 'report_1',
      title: 'Pothole on Main St',
      citizen: { _id: 'citizen_123' },
      status: ReportStatus.SUBMITTED
    };
    mockRepo.findById.mockResolvedValue(report);

    // Act
    const result = await reportService.getReportById('report_1', citizenUser);

    // Assert
    expect(result).toBe(report);
  });

  test('Rule 1: citizen_attempting_to_access_another_citizens_report_is_rejected_with_forbidden', async () => {
    // Arrange
    const citizenUser = { id: 'citizen_attacker', role: 'CITIZEN' };
    const report = {
      _id: 'report_1',
      title: 'Private Report',
      citizen: { _id: 'citizen_owner' },
      status: ReportStatus.SUBMITTED
    };
    mockRepo.findById.mockResolvedValue(report);

    // Act & Assert
    await expect(reportService.getReportById('report_1', citizenUser)).rejects.toThrow(ForbiddenError);
  });

  test('Rule 1: admin_can_access_any_citizens_report', async () => {
    // Arrange
    const adminUser = { id: 'admin_999', role: 'ADMIN' };
    const report = {
      _id: 'report_1',
      title: 'Citizen Report',
      citizen: { _id: 'citizen_123' },
      status: ReportStatus.SUBMITTED
    };
    mockRepo.findById.mockResolvedValue(report);

    // Act
    const result = await reportService.getReportById('report_1', adminUser);

    // Assert
    expect(result).toBe(report);
  });

  // Rule 2: Only Admins can review and manage reports
  test('Rule 2: citizen_attempting_status_update_is_rejected_with_forbidden', async () => {
    // Arrange
    const citizenUser = { id: 'citizen_123', role: 'CITIZEN' };

    // Act & Assert
    await expect(
      reportService.updateReportStatus('report_1', { status: ReportStatus.VERIFIED }, citizenUser)
    ).rejects.toThrow(ForbiddenError);
  });

  // Rule 3: Report status must follow the agreed workflow
  test('Rule 3: admin_attempting_invalid_status_transition_is_rejected_without_state_change', async () => {
    // Arrange
    const adminUser = { id: 'admin_1', role: 'ADMIN' };
    const report = {
      _id: 'report_1',
      title: 'Pothole',
      status: ReportStatus.SUBMITTED,
      citizen: { _id: 'citizen_1' }
    };
    mockRepo.findById.mockResolvedValue(report);

    // Act & Assert: Disallowed transition from SUBMITTED directly to RESOLVED
    await expect(
      reportService.updateReportStatus('report_1', { status: ReportStatus.RESOLVED }, adminUser)
    ).rejects.toThrow(ValidationError);
    expect(report.status).toBe(ReportStatus.SUBMITTED); // Invariant: stored state remains unchanged
    expect(mockRepo.saveReport).not.toHaveBeenCalled();
  });

  test('Rule 3: admin_rejecting_report_without_rejection_reason_is_rejected', async () => {
    // Arrange
    const adminUser = { id: 'admin_1', role: 'ADMIN' };
    const report = {
      _id: 'report_1',
      title: 'Pothole',
      status: ReportStatus.UNDER_REVIEW,
      citizen: { _id: 'citizen_1' }
    };
    mockRepo.findById.mockResolvedValue(report);

    // Act & Assert
    await expect(
      reportService.updateReportStatus('report_1', { status: ReportStatus.REJECTED }, adminUser)
    ).rejects.toThrow(ValidationError);
  });

  // Rule 4: Department assignment must reference a valid department
  test('Rule 4: admin_assigning_nonexistent_department_is_rejected_with_not_found', async () => {
    // Arrange
    const adminUser = { id: 'admin_1', role: 'ADMIN' };
    mockDeptService.getDepartmentById.mockRejectedValue(new NotFoundError('Department not found'));

    // Act & Assert
    await expect(
      reportService.assignDepartment('report_1', { departmentId: 'invalid_dept_id' }, adminUser)
    ).rejects.toThrow(NotFoundError);
  });

  // Rule 5: Notifications must reflect real report events
  test('Rule 5: valid_status_transition_creates_notification_for_report_owner', async () => {
    // Arrange
    const adminUser = { id: 'admin_1', role: 'ADMIN' };
    const report = {
      _id: 'report_10',
      title: 'Broken Streetlight',
      status: ReportStatus.SUBMITTED,
      citizen: { _id: 'citizen_owner_id' }
    };
    mockRepo.findById.mockResolvedValue(report);
    mockRepo.saveReport.mockImplementation(async (r) => r);

    // Act: Valid transition SUBMITTED -> UNDER_REVIEW
    await reportService.updateReportStatus('report_10', { status: ReportStatus.UNDER_REVIEW }, adminUser);

    // Assert
    expect(mockNotifService.notifyCitizen).toHaveBeenCalledTimes(1);
    expect(mockNotifService.notifyCitizen).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: 'citizen_owner_id',
        reportId: 'report_10'
      })
    );
  });

  // Cloudinary Image Upload Unit Tests
  describe('Cloudinary Image Upload Workflow', () => {
    let mockCloudService;

    beforeEach(() => {
      mockCloudService = {
        uploadImageStream: jest.fn(),
        deleteImage: jest.fn()
      };
      reportService = new ReportService(mockRepo, mockDeptService, mockNotifService, mockCloudService);
    });

    test('createReport_without_image_creates_report_with_null_photo_fields', async () => {
      const input = {
        title: 'Water Leak',
        description: 'Pipe broken in residential lane',
        category: 'WATER_LEAKAGE',
        location: { address: 'Park Avenue' }
      };
      const createdDoc = { _id: 'rep_1', ...input, citizen: 'cit_1', status: ReportStatus.SUBMITTED };
      mockRepo.createReport.mockResolvedValue(createdDoc);

      const result = await reportService.createReport('cit_1', input);

      expect(result).toBe(createdDoc);
      expect(mockCloudService.uploadImageStream).not.toHaveBeenCalled();
      expect(mockRepo.createReport).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Water Leak',
          citizen: 'cit_1',
          status: ReportStatus.SUBMITTED
        })
      );
    });

    test('createReport_with_valid_image_uploads_to_cloudinary_and_stores_url_and_public_id', async () => {
      const input = {
        title: 'Pothole on Main St',
        description: 'Large crater in road',
        category: 'POTHOLE',
        location: { address: 'Main St 10' }
      };
      const dummyFile = {
        buffer: Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01]),
        mimetype: 'image/jpeg',
        originalname: 'pothole.jpg'
      };

      mockCloudService.uploadImageStream.mockResolvedValue({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1234/fixmystreet/reports/abc.jpg',
        public_id: 'fixmystreet/reports/abc'
      });

      const savedReport = {
        _id: 'rep_2',
        ...input,
        photoUrl: 'https://res.cloudinary.com/demo/image/upload/v1234/fixmystreet/reports/abc.jpg',
        photoPublicId: 'fixmystreet/reports/abc',
        citizen: 'cit_1',
        status: ReportStatus.SUBMITTED
      };
      mockRepo.createReport.mockResolvedValue(savedReport);

      const result = await reportService.createReport('cit_1', input, dummyFile);

      expect(mockCloudService.uploadImageStream).toHaveBeenCalledWith(dummyFile.buffer);
      expect(mockRepo.createReport).toHaveBeenCalledWith(
        expect.objectContaining({
          photoUrl: 'https://res.cloudinary.com/demo/image/upload/v1234/fixmystreet/reports/abc.jpg',
          photoPublicId: 'fixmystreet/reports/abc'
        })
      );
      expect(result).toBe(savedReport);
    });

    test('createReport_when_cloudinary_fails_throws_error_and_does_not_save_to_db', async () => {
      const input = {
        title: 'Broken Light',
        description: 'Streetlight pole fallen',
        category: 'STREETLIGHT',
        location: { address: 'Cross Rd 4' }
      };
      const dummyFile = {
        buffer: Buffer.from([0xFF, 0xD8, 0xFF]),
        mimetype: 'image/jpeg',
        originalname: 'light.jpg'
      };

      mockCloudService.uploadImageStream.mockRejectedValue(new Error('Network timeout to Cloudinary'));

      await expect(reportService.createReport('cit_1', input, dummyFile)).rejects.toThrow();
      expect(mockRepo.createReport).not.toHaveBeenCalled();
    });

    test('createReport_when_database_save_fails_cleans_up_uploaded_cloudinary_asset', async () => {
      const input = {
        title: 'Overflowing Bin',
        description: 'Waste overflowing onto footpath',
        category: 'GARBAGE',
        location: { address: 'Market St' }
      };
      const dummyFile = {
        buffer: Buffer.from([0xFF, 0xD8, 0xFF]),
        mimetype: 'image/jpeg',
        originalname: 'garbage.jpg'
      };

      mockCloudService.uploadImageStream.mockResolvedValue({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1234/fixmystreet/reports/waste123.jpg',
        public_id: 'fixmystreet/reports/waste123'
      });
      mockCloudService.deleteImage.mockResolvedValue({ result: 'ok' });

      mockRepo.createReport.mockRejectedValue(new Error('MongoDB connection lost'));

      await expect(reportService.createReport('cit_1', input, dummyFile)).rejects.toThrow('MongoDB connection lost');

      expect(mockCloudService.deleteImage).toHaveBeenCalledWith('fixmystreet/reports/waste123');
    });

    test('createReport_strips_client_supplied_photoPublicId_and_preserves_external_urls', async () => {
      const input = {
        title: 'External image report',
        description: 'Seeded or external image report',
        category: 'POTHOLE',
        location: { address: 'Highway 1' },
        photoUrl: 'https://images.unsplash.com/photo-1515162816999',
        photoPublicId: 'malicious-injected-id'
      };
      mockRepo.createReport.mockResolvedValue({ _id: 'rep_3', ...input });

      await reportService.createReport('cit_1', input);

      expect(mockRepo.createReport).toHaveBeenCalledWith(
        expect.objectContaining({
          photoUrl: 'https://images.unsplash.com/photo-1515162816999'
        })
      );
      expect(mockRepo.createReport).not.toHaveBeenCalledWith(
        expect.objectContaining({
          photoPublicId: 'malicious-injected-id'
        })
      );
    });
  });
});
