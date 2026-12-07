const bcrypt = require('bcryptjs');
const { User, UserRoles, EmployeeAccountStatuses } = require('../users/user.model');
const { Department } = require('../departments/department.model');
const {
  DepartmentEmployeeApplication,
  ApplicationStatus,
  DocumentTypes
} = require('./employee-application.model');
const documentStorage = require('./document-storage');
const authService = require('../auth/auth.service');
const notificationService = require('../notifications/notification.service');
const { NotificationEvents } = require('../notifications/notification.model');
const slaService = require('../sla/sla.service');
const { ActivityEventTypes, ActivityVisibility, ActorTypes } = require('../sla/activity-log.model');
const { validateDocumentMagicBytes } = require('../../shared/middleware/upload.middleware');
const {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError
} = require('../../shared/errors/app-error');

function snapshotDocuments(docs = []) {
  return docs.map((d) => ({
    documentType: d.documentType || DocumentTypes.OTHER,
    originalFilename: d.originalFilename,
    mimeType: d.mimeType,
    fileSizeBytes: d.fileSizeBytes,
    uploadedAt: d.uploadedAt || new Date()
  }));
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class EmployeeApplicationService {
  serializeApplication(app, scope = 'ADMIN') {
    if (!app) return null;
    const obj = typeof app.toJSON === 'function' ? app.toJSON() : { ...app };
    delete obj.__v;

    const appId = obj._id?.toString();
    const docs = Array.isArray(obj.documents) ? obj.documents : [];
    obj.documents = docs.map((doc) => {
      const clean = { ...doc };
      delete clean.storageKey;
      const docId = clean._id?.toString();
      clean.previewUrl =
        scope === 'SELF'
          ? `/api/v1/department-employee-applications/me/documents/${docId}`
          : `/api/v1/admin/department-employee-applications/${appId}/documents/${docId}`;
      return clean;
    });

    return obj;
  }

  async persistUploadedDocuments(files = [], documentTypes = []) {
    const savedDocs = [];
    const createdStorageKeys = [];

    try {
      for (let idx = 0; idx < files.length; idx += 1) {
        const file = files[idx];
        const verifiedMime = validateDocumentMagicBytes(file.buffer);
        if (!verifiedMime) {
          throw new ValidationError(
            `Invalid document content in "${file.originalname || 'file'}"`
          );
        }

        const storageKey = await documentStorage.saveDocumentBuffer(file.buffer, verifiedMime);
        createdStorageKeys.push(storageKey);

        const requestedType = Array.isArray(documentTypes) ? documentTypes[idx] : null;
        const resolvedType = Object.values(DocumentTypes).includes(requestedType)
          ? requestedType
          : DocumentTypes.OTHER;

        savedDocs.push({
          documentType: resolvedType,
          originalFilename: file.originalname || `document-${idx + 1}`,
          mimeType: verifiedMime,
          fileSizeBytes: file.size || file.buffer.length,
          storageKey,
          uploadedAt: new Date()
        });
      }
      return { savedDocs, createdStorageKeys };
    } catch (err) {
      await Promise.all(createdStorageKeys.map((key) => documentStorage.deleteDocumentFile(key)));
      throw err;
    }
  }

  async populateApplication(query) {
    return query
      .populate('requestedDepartment', 'name code description')
      .populate('reviewedBy', 'name role')
      .populate('applicant', 'name email role department employeeStatus employeeId designation isActive')
      .populate('history.requestedDepartment', 'name code')
      .populate('history.actedBy', 'name role');
  }

  /**
   * Public application submission for aspiring department employees.
   * Creates a User account in PENDING state (role CITIZEN, department null) and an application record.
   */
  async submitApplication(input, files = []) {
    const normalizedEmail = input.email.toLowerCase().trim();
    const trimmedEmployeeId = input.employeeId.trim();

    if (!Array.isArray(files) || files.length === 0) {
      throw new ValidationError('At least one supporting employment document is required');
    }

    const department = await Department.findById(input.requestedDepartment);
    if (!department) {
      throw new NotFoundError('Selected municipal department was not found');
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      if (existingUser.employeeStatus === EmployeeAccountStatuses.PENDING) {
        throw new ConflictError('An application for this email is already pending Admin review');
      }
      if (existingUser.employeeStatus === EmployeeAccountStatuses.REJECTED) {
        throw new ConflictError(
          'A previous application with this email was rejected. Please sign in to edit and resubmit it.'
        );
      }
      throw new ConflictError('An account with this email address already exists');
    }

    const duplicateStaffId = await DepartmentEmployeeApplication.findOne({
      employeeId: { $regex: `^${escapeRegex(trimmedEmployeeId)}$`, $options: 'i' },
      status: { $in: [ApplicationStatus.PENDING, ApplicationStatus.APPROVED] }
    });
    if (duplicateStaffId) {
      throw new ConflictError('An active or pending application with this Employee ID already exists');
    }

    const { savedDocs, createdStorageKeys } = await this.persistUploadedDocuments(
      files,
      input.documentTypes
    );

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(input.password, salt);
    const now = new Date();

    let createdUser = null;
    let application = null;

    try {
      // Security: Never assign DEPARTMENT_EMPLOYEE role before Admin approval
      createdUser = await User.create({
        name: input.fullName.trim(),
        email: normalizedEmail,
        phone: input.phone.trim(),
        password: hashedPassword,
        role: UserRoles.CITIZEN,
        department: null,
        employeeId: trimmedEmployeeId,
        designation: input.designation.trim(),
        employeeStatus: EmployeeAccountStatuses.PENDING,
        isActive: true
      });

      application = await DepartmentEmployeeApplication.create({
        applicant: createdUser._id,
        fullName: input.fullName.trim(),
        email: normalizedEmail,
        phone: input.phone.trim(),
        employeeId: trimmedEmployeeId,
        designation: input.designation.trim(),
        requestedDepartment: department._id,
        documents: savedDocs,
        status: ApplicationStatus.PENDING,
        submittedAt: now,
        revisionNumber: 1,
        history: [
          {
            revisionNumber: 1,
            action: 'SUBMITTED',
            status: ApplicationStatus.PENDING,
            fullName: input.fullName.trim(),
            phone: input.phone.trim(),
            employeeId: trimmedEmployeeId,
            designation: input.designation.trim(),
            requestedDepartment: department._id,
            documents: snapshotDocuments(savedDocs),
            actedBy: createdUser._id,
            actedAt: now
          }
        ]
      });
    } catch (err) {
      if (createdUser?._id) {
        await User.findByIdAndDelete(createdUser._id).catch(() => {});
      }
      await Promise.all(createdStorageKeys.map((key) => documentStorage.deleteDocumentFile(key)));
      throw err;
    }

    await slaService.logEvent({
      reportId: null,
      eventType: ActivityEventTypes.EMPLOYEE_APPLICATION_SUBMITTED,
      actorId: createdUser._id,
      actorType: ActorTypes.SYSTEM,
      visibility: ActivityVisibility.INTERNAL,
      newValue: {
        applicationId: application._id.toString(),
        employeeId: trimmedEmployeeId,
        department: department.code
      },
      description: `Department employee application submitted for ${department.name} (${trimmedEmployeeId})`,
      note: `Applicant ${input.fullName.trim()} requested ${department.code}`
    });

    await notificationService.notifyAdmins({
      applicationId: application._id,
      event: NotificationEvents.EMPLOYEE_APPLICATION_SUBMITTED,
      title: 'New Department Employee Application',
      message: `${input.fullName.trim()} applied for ${department.name} (${department.code}) verification.`
    });

    await notificationService.notifyUser({
      recipientId: createdUser._id,
      applicationId: application._id,
      event: NotificationEvents.EMPLOYEE_APPLICATION_SUBMITTED,
      title: 'Employee Application Submitted',
      message: `Your Department Employee application for ${department.name} is pending administrator review.`
    });

    const populated = await this.populateApplication(
      DepartmentEmployeeApplication.findById(application._id)
    );
    const token = authService.generateToken(createdUser);

    return {
      user: createdUser.toJSON(),
      application: this.serializeApplication(populated, 'SELF'),
      token
    };
  }

  async getMyApplication(userId) {
    const application = await this.populateApplication(
      DepartmentEmployeeApplication.findOne({ applicant: userId })
    );
    if (!application) {
      throw new NotFoundError('No department employee application found for your account');
    }
    return this.serializeApplication(application, 'SELF');
  }

  async applyDetailsAndDocuments(application, input, files = []) {
    const nextDepartmentId = input.requestedDepartment || application.requestedDepartment.toString();
    const department = await Department.findById(nextDepartmentId);
    if (!department) {
      throw new NotFoundError('Selected municipal department was not found');
    }

    const nextEmployeeId = input.employeeId ? input.employeeId.trim() : application.employeeId;
    if (input.employeeId) {
      const duplicateStaffId = await DepartmentEmployeeApplication.findOne({
        _id: { $ne: application._id },
        employeeId: { $regex: `^${escapeRegex(nextEmployeeId)}$`, $options: 'i' },
        status: { $in: [ApplicationStatus.PENDING, ApplicationStatus.APPROVED] }
      });
      if (duplicateStaffId) {
        throw new ConflictError('Another active or pending application already uses this Employee ID');
      }
    }

    let retainedDocs = application.documents;
    if (Array.isArray(input.keepDocumentIds)) {
      const keepSet = new Set(input.keepDocumentIds.map((id) => id.toString()));
      retainedDocs = application.documents.filter((doc) => keepSet.has(doc._id.toString()));
    }

    const { savedDocs, createdStorageKeys } =
      files.length > 0
        ? await this.persistUploadedDocuments(files, input.documentTypes)
        : { savedDocs: [], createdStorageKeys: [] };

    const mergedDocs = [...retainedDocs, ...savedDocs];
    if (mergedDocs.length === 0) {
      await Promise.all(createdStorageKeys.map((key) => documentStorage.deleteDocumentFile(key)));
      throw new ValidationError('At least one supporting document must remain attached to the application');
    }

    return {
      department,
      nextEmployeeId,
      mergedDocs,
      createdStorageKeys
    };
  }

  async updateMyApplication(userId, input = {}, files = []) {
    const application = await DepartmentEmployeeApplication.findOne({ applicant: userId });
    if (!application) {
      throw new NotFoundError('No department employee application found for your account');
    }

    if (application.status === ApplicationStatus.APPROVED) {
      throw new ConflictError('Approved applications cannot be edited');
    }

    const { department, nextEmployeeId, mergedDocs, createdStorageKeys } =
      await this.applyDetailsAndDocuments(application, input, files);

    try {
      if (input.fullName) application.fullName = input.fullName.trim();
      if (input.phone) application.phone = input.phone.trim();
      application.employeeId = nextEmployeeId;
      if (input.designation) application.designation = input.designation.trim();
      application.requestedDepartment = department._id;
      application.documents = mergedDocs;

      application.history.push({
        revisionNumber: application.revisionNumber,
        action: 'UPDATED',
        status: application.status,
        fullName: application.fullName,
        phone: application.phone,
        employeeId: application.employeeId,
        designation: application.designation,
        requestedDepartment: department._id,
        documents: snapshotDocuments(mergedDocs),
        actedBy: userId,
        actedAt: new Date()
      });

      await application.save();

      await User.findByIdAndUpdate(userId, {
        name: application.fullName,
        phone: application.phone,
        employeeId: application.employeeId,
        designation: application.designation
      });
    } catch (err) {
      await Promise.all(createdStorageKeys.map((key) => documentStorage.deleteDocumentFile(key)));
      throw err;
    }

    const populated = await this.populateApplication(
      DepartmentEmployeeApplication.findById(application._id)
    );
    return this.serializeApplication(populated, 'SELF');
  }

  async resubmitMyApplication(userId, input = {}, files = []) {
    const application = await DepartmentEmployeeApplication.findOne({ applicant: userId });
    if (!application) {
      throw new NotFoundError('No department employee application found for your account');
    }

    if (application.status !== ApplicationStatus.REJECTED) {
      throw new ValidationError('Only rejected applications can be resubmitted for fresh review');
    }

    const { department, nextEmployeeId, mergedDocs, createdStorageKeys } =
      await this.applyDetailsAndDocuments(application, input, files);

    const now = new Date();
    const nextRevision = (application.revisionNumber || 1) + 1;

    try {
      if (input.fullName) application.fullName = input.fullName.trim();
      if (input.phone) application.phone = input.phone.trim();
      application.employeeId = nextEmployeeId;
      if (input.designation) application.designation = input.designation.trim();
      application.requestedDepartment = department._id;
      application.documents = mergedDocs;
      application.status = ApplicationStatus.PENDING;
      application.resubmittedAt = now;
      application.revisionNumber = nextRevision;
      // Preserve rejection info inside history[] while resetting current review fields
      application.rejectionReason = null;
      application.adminRemarks = null;
      application.reviewedBy = null;
      application.reviewedAt = null;

      application.history.push({
        revisionNumber: nextRevision,
        action: 'RESUBMITTED',
        status: ApplicationStatus.PENDING,
        fullName: application.fullName,
        phone: application.phone,
        employeeId: application.employeeId,
        designation: application.designation,
        requestedDepartment: department._id,
        documents: snapshotDocuments(mergedDocs),
        actedBy: userId,
        actedAt: now
      });

      await application.save();

      await User.findByIdAndUpdate(userId, {
        name: application.fullName,
        phone: application.phone,
        employeeId: application.employeeId,
        designation: application.designation,
        employeeStatus: EmployeeAccountStatuses.PENDING,
        role: UserRoles.CITIZEN,
        department: null
      });
    } catch (err) {
      await Promise.all(createdStorageKeys.map((key) => documentStorage.deleteDocumentFile(key)));
      throw err;
    }

    await slaService.logEvent({
      reportId: null,
      eventType: ActivityEventTypes.EMPLOYEE_APPLICATION_RESUBMITTED,
      actorId: userId,
      actorType: ActorTypes.SYSTEM,
      visibility: ActivityVisibility.INTERNAL,
      newValue: {
        applicationId: application._id.toString(),
        revisionNumber: nextRevision,
        department: department.code
      },
      description: `Resubmitted department employee application (Rev ${nextRevision}) for ${department.name}`,
      note: `Applicant ${application.fullName} resubmitted for review`
    });

    await notificationService.notifyAdmins({
      applicationId: application._id,
      event: NotificationEvents.EMPLOYEE_APPLICATION_RESUBMITTED,
      title: 'Resubmitted Employee Application',
      message: `${application.fullName} resubmitted an employee application for ${department.name}.`
    });

    await notificationService.notifyUser({
      recipientId: userId,
      applicationId: application._id,
      event: NotificationEvents.EMPLOYEE_APPLICATION_RESUBMITTED,
      title: 'Application Resubmitted',
      message: `Your updated employee application for ${department.name} is back in Pending review.`
    });

    const populated = await this.populateApplication(
      DepartmentEmployeeApplication.findById(application._id)
    );
    return this.serializeApplication(populated, 'SELF');
  }

  async getMyDocument(userId, docId) {
    const application = await DepartmentEmployeeApplication.findOne({ applicant: userId });
    if (!application) {
      throw new NotFoundError('Application not found');
    }

    const doc = application.documents.id(docId);
    if (!doc) {
      throw new NotFoundError('Document not found');
    }

    const buffer = await documentStorage.readDocumentBuffer(doc.storageKey);
    return {
      buffer,
      mimeType: doc.mimeType,
      originalFilename: doc.originalFilename
    };
  }

  async listAdminApplications({ status, department, search, page = 1, limit = 20 } = {}) {
    const query = {};
    if (status) query.status = status;
    if (department) query.requestedDepartment = department;
    if (search && search.trim()) {
      const escaped = escapeRegex(search.trim());
      query.$or = [
        { fullName: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
        { employeeId: { $regex: escaped, $options: 'i' } },
        { designation: { $regex: escaped, $options: 'i' } }
      ];
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [applications, totalCount, pendingCount, approvedCount, rejectedCount] = await Promise.all([
      this.populateApplication(
        DepartmentEmployeeApplication.find(query)
          .sort({ updatedAt: -1, submittedAt: -1 })
          .skip(skip)
          .limit(safeLimit)
      ),
      DepartmentEmployeeApplication.countDocuments(query),
      DepartmentEmployeeApplication.countDocuments({ status: ApplicationStatus.PENDING }),
      DepartmentEmployeeApplication.countDocuments({ status: ApplicationStatus.APPROVED }),
      DepartmentEmployeeApplication.countDocuments({ status: ApplicationStatus.REJECTED })
    ]);

    return {
      applications: applications.map((a) => this.serializeApplication(a, 'ADMIN')),
      counts: {
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount
      },
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  async getAdminApplicationById(applicationId) {
    const application = await this.populateApplication(
      DepartmentEmployeeApplication.findById(applicationId)
    );
    if (!application) {
      throw new NotFoundError('Department employee application not found');
    }
    return this.serializeApplication(application, 'ADMIN');
  }

  async getAdminDocument(applicationId, docId) {
    const application = await DepartmentEmployeeApplication.findById(applicationId);
    if (!application) {
      throw new NotFoundError('Department employee application not found');
    }

    const doc = application.documents.id(docId);
    if (!doc) {
      throw new NotFoundError('Verification document not found');
    }

    const buffer = await documentStorage.readDocumentBuffer(doc.storageKey);
    return {
      buffer,
      mimeType: doc.mimeType,
      originalFilename: doc.originalFilename
    };
  }

  async approveApplication(applicationId, { adminRemarks } = {}, adminUser) {
    if (!adminUser || adminUser.role !== UserRoles.ADMIN) {
      throw new ForbiddenError('Only administrators can approve employee applications');
    }

    const existing = await DepartmentEmployeeApplication.findById(applicationId);
    if (!existing) {
      throw new NotFoundError('Department employee application not found');
    }

    if (existing.status !== ApplicationStatus.PENDING) {
      throw new ConflictError(
        `Application has already been ${existing.status.toLowerCase()} and cannot be approved again`
      );
    }

    const department = await Department.findById(existing.requestedDepartment);
    if (!department) {
      throw new NotFoundError('Requested department no longer exists');
    }

    const now = new Date();
    const remarks = adminRemarks?.trim() || null;

    const historyEntry = {
      revisionNumber: existing.revisionNumber || 1,
      action: 'APPROVED',
      status: ApplicationStatus.APPROVED,
      fullName: existing.fullName,
      phone: existing.phone,
      employeeId: existing.employeeId,
      designation: existing.designation,
      requestedDepartment: department._id,
      documents: snapshotDocuments(existing.documents),
      adminRemarks: remarks,
      actedBy: adminUser.id,
      actedAt: now
    };

    // Atomic conditional transition prevents concurrent double approvals
    const approvedApp = await DepartmentEmployeeApplication.findOneAndUpdate(
      { _id: applicationId, status: ApplicationStatus.PENDING },
      {
        $set: {
          status: ApplicationStatus.APPROVED,
          adminRemarks: remarks,
          rejectionReason: null,
          reviewedBy: adminUser.id,
          reviewedAt: now
        },
        $push: { history: historyEntry }
      },
      { new: true }
    );

    if (!approvedApp) {
      throw new ConflictError('Application state changed concurrently and could not be approved');
    }

    try {
      const updatedUser = await User.findByIdAndUpdate(
        existing.applicant,
        {
          $set: {
            name: existing.fullName,
            phone: existing.phone,
            role: UserRoles.DEPARTMENT_EMPLOYEE,
            department: department._id,
            employeeId: existing.employeeId,
            designation: existing.designation,
            employeeStatus: EmployeeAccountStatuses.APPROVED,
            isActive: true
          }
        },
        { new: true, runValidators: true }
      );

      if (!updatedUser) {
        throw new NotFoundError('Applicant user account not found');
      }
    } catch (err) {
      // Compensating rollback to maintain atomic consistency between User & Application
      await DepartmentEmployeeApplication.findByIdAndUpdate(applicationId, {
        $set: {
          status: ApplicationStatus.PENDING,
          adminRemarks: existing.adminRemarks,
          rejectionReason: existing.rejectionReason,
          reviewedBy: existing.reviewedBy,
          reviewedAt: existing.reviewedAt
        },
        $pop: { history: 1 }
      }).catch(() => {});
      throw err;
    }

    await slaService.logEvent({
      reportId: null,
      eventType: ActivityEventTypes.EMPLOYEE_APPLICATION_APPROVED,
      actorId: adminUser.id,
      actorType: ActorTypes.ADMIN,
      visibility: ActivityVisibility.INTERNAL,
      newValue: {
        applicationId: approvedApp._id.toString(),
        applicantId: existing.applicant.toString(),
        department: department.code,
        employeeId: existing.employeeId
      },
      description: `Approved employee application for ${existing.fullName} (${department.code})`,
      note: remarks || `Approved for ${department.name}`
    });

    await notificationService.notifyUser({
      recipientId: existing.applicant,
      applicationId: approvedApp._id,
      event: NotificationEvents.EMPLOYEE_APPLICATION_APPROVED,
      title: 'Employee Application Approved',
      message: `Your application for ${department.name} (${department.code}) has been approved. You may now access the Department Workspace.`
    });

    const populated = await this.populateApplication(
      DepartmentEmployeeApplication.findById(approvedApp._id)
    );
    return this.serializeApplication(populated, 'ADMIN');
  }

  async rejectApplication(applicationId, { rejectionReason, adminRemarks } = {}, adminUser) {
    if (!adminUser || adminUser.role !== UserRoles.ADMIN) {
      throw new ForbiddenError('Only administrators can reject employee applications');
    }

    const existing = await DepartmentEmployeeApplication.findById(applicationId);
    if (!existing) {
      throw new NotFoundError('Department employee application not found');
    }

    if (existing.status !== ApplicationStatus.PENDING) {
      throw new ConflictError(
        `Application has already been ${existing.status.toLowerCase()} and cannot be rejected again`
      );
    }

    const now = new Date();
    const cleanReason = rejectionReason.trim();
    const cleanRemarks = adminRemarks?.trim() || null;

    const historyEntry = {
      revisionNumber: existing.revisionNumber || 1,
      action: 'REJECTED',
      status: ApplicationStatus.REJECTED,
      fullName: existing.fullName,
      phone: existing.phone,
      employeeId: existing.employeeId,
      designation: existing.designation,
      requestedDepartment: existing.requestedDepartment,
      documents: snapshotDocuments(existing.documents),
      rejectionReason: cleanReason,
      adminRemarks: cleanRemarks,
      actedBy: adminUser.id,
      actedAt: now
    };

    const rejectedApp = await DepartmentEmployeeApplication.findOneAndUpdate(
      { _id: applicationId, status: ApplicationStatus.PENDING },
      {
        $set: {
          status: ApplicationStatus.REJECTED,
          rejectionReason: cleanReason,
          adminRemarks: cleanRemarks,
          reviewedBy: adminUser.id,
          reviewedAt: now
        },
        $push: { history: historyEntry }
      },
      { new: true }
    );

    if (!rejectedApp) {
      throw new ConflictError('Application state changed concurrently and could not be rejected');
    }

    try {
      await User.findByIdAndUpdate(existing.applicant, {
        $set: {
          role: UserRoles.CITIZEN,
          department: null,
          employeeStatus: EmployeeAccountStatuses.REJECTED
        }
      });
    } catch (err) {
      await DepartmentEmployeeApplication.findByIdAndUpdate(applicationId, {
        $set: {
          status: ApplicationStatus.PENDING,
          rejectionReason: existing.rejectionReason,
          adminRemarks: existing.adminRemarks,
          reviewedBy: existing.reviewedBy,
          reviewedAt: existing.reviewedAt
        },
        $pop: { history: 1 }
      }).catch(() => {});
      throw err;
    }

    await slaService.logEvent({
      reportId: null,
      eventType: ActivityEventTypes.EMPLOYEE_APPLICATION_REJECTED,
      actorId: adminUser.id,
      actorType: ActorTypes.ADMIN,
      visibility: ActivityVisibility.INTERNAL,
      newValue: {
        applicationId: rejectedApp._id.toString(),
        applicantId: existing.applicant.toString(),
        rejectionReason: cleanReason
      },
      description: `Rejected employee application for ${existing.fullName}`,
      note: cleanReason
    });

    await notificationService.notifyUser({
      recipientId: existing.applicant,
      applicationId: rejectedApp._id,
      event: NotificationEvents.EMPLOYEE_APPLICATION_REJECTED,
      title: 'Employee Application Rejected',
      message: `Your Department Employee application was rejected: ${cleanReason}. You may update your details and resubmit.`
    });

    const populated = await this.populateApplication(
      DepartmentEmployeeApplication.findById(rejectedApp._id)
    );
    return this.serializeApplication(populated, 'ADMIN');
  }

  async listApprovedEmployees({ department, isActive, search, page = 1, limit = 25 } = {}) {
    const query = {
      role: UserRoles.DEPARTMENT_EMPLOYEE,
      employeeStatus: {
        $in: [EmployeeAccountStatuses.APPROVED, EmployeeAccountStatuses.SUSPENDED]
      }
    };

    if (department) query.department = department;
    if (isActive === 'true') query.isActive = true;
    else if (isActive === 'false') query.isActive = false;

    if (search && search.trim()) {
      const escaped = escapeRegex(search.trim());
      query.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
        { employeeId: { $regex: escaped, $options: 'i' } },
        { designation: { $regex: escaped, $options: 'i' } }
      ];
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 25, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [users, totalCount] = await Promise.all([
      User.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .populate('department', 'name code'),
      User.countDocuments(query)
    ]);

    const userIds = users.map((u) => u._id);
    const applications = userIds.length
      ? await this.populateApplication(
          DepartmentEmployeeApplication.find({ applicant: { $in: userIds } })
        )
      : [];
    const appMap = new Map(applications.map((a) => [a.applicant._id.toString(), this.serializeApplication(a, 'ADMIN')]));

    const employees = users.map((u) => {
      const sanitizedUser = u.toJSON();
      return {
        ...sanitizedUser,
        application: appMap.get(u._id.toString()) || null
      };
    });

    return {
      employees,
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  async listActiveEmployeesForDepartment(departmentId) {
    const dept = await Department.findById(departmentId);
    if (!dept) {
      throw new NotFoundError(`Department with ID ${departmentId} not found`);
    }

    const employees = await User.find({
      role: UserRoles.DEPARTMENT_EMPLOYEE,
      department: departmentId,
      employeeStatus: EmployeeAccountStatuses.APPROVED,
      isActive: true
    })
      .sort({ name: 1 })
      .select('_id name employeeId designation department');

    return employees;
  }

  async updateEmployeeAccess(userId, { isActive, adminRemarks } = {}, adminUser) {
    if (!adminUser || adminUser.role !== UserRoles.ADMIN) {
      throw new ForbiddenError('Only administrators can manage employee access');
    }

    const user = await User.findOne({
      _id: userId,
      role: UserRoles.DEPARTMENT_EMPLOYEE
    }).populate('department', 'name code');

    if (!user) {
      throw new NotFoundError('Department employee account not found');
    }

    user.isActive = Boolean(isActive);
    user.employeeStatus = isActive
      ? EmployeeAccountStatuses.APPROVED
      : EmployeeAccountStatuses.SUSPENDED;
    if (!isActive) {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }

    await user.save();

    await slaService.logEvent({
      reportId: null,
      eventType: ActivityEventTypes.EMPLOYEE_ACCESS_UPDATED,
      actorId: adminUser.id,
      actorType: ActorTypes.ADMIN,
      visibility: ActivityVisibility.INTERNAL,
      newValue: {
        employeeUserId: user._id.toString(),
        isActive: user.isActive,
        employeeStatus: user.employeeStatus
      },
      description: `${user.isActive ? 'Activated' : 'Suspended'} employee access for ${user.name}`,
      note: adminRemarks?.trim() || null
    });

    return user.toJSON();
  }
}

module.exports = new EmployeeApplicationService();
module.exports.EmployeeApplicationService = EmployeeApplicationService;
