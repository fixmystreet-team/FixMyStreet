const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const { User, UserRoles, EmployeeAccountStatuses } = require('../src/modules/users/user.model');
const { Department } = require('../src/modules/departments/department.model');
const { IssueReport } = require('../src/modules/reports/report.model');
const { Notification } = require('../src/modules/notifications/notification.model');
const { ActivityLog, ActorTypes } = require('../src/modules/sla/activity-log.model');
const {
  DepartmentEmployeeApplication,
  ApplicationStatus
} = require('../src/modules/employee-applications/employee-application.model');
const { UPLOAD_ROOT } = require('../src/modules/employee-applications/document-storage');
const cloudinaryService = require('../src/config/cloudinary');

const VALID_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
const VALID_JPEG_BUFFER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01
]);
const SPOOFED_BUFFER = Buffer.from('NOT_A_REAL_PDF_OR_IMAGE_EXECUTABLE');

describe('Department Employee Verification & Scoped Operations — Integration Tests', () => {
  let mongoServer;
  let pwdDept;
  let wssDept;
  let adminUser;
  let adminToken;
  let citizenUser;
  let citizenToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
    if (fs.existsSync(UPLOAD_ROOT)) {
      const files = await fs.promises.readdir(UPLOAD_ROOT);
      await Promise.all(
        files.map((f) => fs.promises.unlink(path.join(UPLOAD_ROOT, f)).catch(() => {}))
      );
    }
  }, 60000);

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Department.deleteMany({}),
      DepartmentEmployeeApplication.deleteMany({}),
      IssueReport.deleteMany({}),
      Notification.deleteMany({}),
      ActivityLog.deleteMany({})
    ]);

    if (fs.existsSync(UPLOAD_ROOT)) {
      const files = await fs.promises.readdir(UPLOAD_ROOT);
      await Promise.all(
        files.map((f) => fs.promises.unlink(path.join(UPLOAD_ROOT, f)).catch(() => {}))
      );
    }

    pwdDept = await Department.create({
      name: 'Public Works Department',
      code: 'PWD',
      description: 'Roads & potholes'
    });
    wssDept = await Department.create({
      name: 'Water Supply & Sewerage',
      code: 'WSS',
      description: 'Water & drainage'
    });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash('Password123!', salt);

    adminUser = await User.create({
      name: 'Chief Admin',
      email: 'admin@fixmystreet.gov',
      password: hashedPassword,
      role: UserRoles.ADMIN
    });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@fixmystreet.gov', password: 'Password123!' });
    adminToken = adminLogin.body.data.token;

    const citizenReg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Citizen One',
        email: 'citizen1@example.com',
        password: 'Password123!',
        role: 'DEPARTMENT_EMPLOYEE' // Attempted privilege escalation must be ignored
      });
    expect(citizenReg.status).toBe(201);
    expect(citizenReg.body.data.user.role).toBe(UserRoles.CITIZEN);
    expect(citizenReg.body.data.user.department).toBeNull();
    citizenUser = citizenReg.body.data.user;
    citizenToken = citizenReg.body.data.token;
  });

  async function submitEmployeeApp({
    fullName = 'Vikram Desai',
    email = 'vikram@city.gov',
    phone = '+91 9825001101',
    password = 'StaffPass123!',
    employeeId = 'PWD-101',
    designation = 'Road Engineer',
    deptId = pwdDept._id.toString()
  } = {}) {
    return request(app)
      .post('/api/v1/department-employee-applications')
      .field('fullName', fullName)
      .field('email', email)
      .field('phone', phone)
      .field('password', password)
      .field('confirmPassword', password)
      .field('employeeId', employeeId)
      .field('designation', designation)
      .field('requestedDepartment', deptId)
      .field('documentTypes', JSON.stringify(['EMPLOYEE_ID_CARD']))
      .attach('documents', VALID_PDF_BUFFER, {
        filename: 'staff-id.pdf',
        contentType: 'application/pdf'
      });
  }

  test('1. Application submission, validation, duplicate blocking, and strict PENDING isolation', async () => {
    // Public department directory exposes safe metadata without auth
    const pubDeptRes = await request(app).get('/api/v1/departments/public');
    expect(pubDeptRes.status).toBe(200);
    expect(pubDeptRes.body.data.departments.length).toBe(2);

    // Rejects spoofed document binary bytes
    const spoofedRes = await request(app)
      .post('/api/v1/department-employee-applications')
      .field('fullName', 'Fake Doc')
      .field('email', 'fake@city.gov')
      .field('phone', '+91 9825009999')
      .field('password', 'Password123!')
      .field('confirmPassword', 'Password123!')
      .field('employeeId', 'PWD-999')
      .field('designation', 'Engineer')
      .field('requestedDepartment', pwdDept._id.toString())
      .attach('documents', SPOOFED_BUFFER, {
        filename: 'spoof.pdf',
        contentType: 'application/pdf'
      });
    expect(spoofedRes.status).toBe(400);

    // Valid application submission creates PENDING record & keeps role as CITIZEN (no dept access)
    const submitRes = await submitEmployeeApp();
    expect(submitRes.status).toBe(201);
    const { user, application, token: pendingToken } = submitRes.body.data;
    expect(user.role).toBe(UserRoles.CITIZEN);
    expect(user.employeeStatus).toBe(EmployeeAccountStatuses.PENDING);
    expect(user.department).toBeNull();
    expect(application.status).toBe(ApplicationStatus.PENDING);
    expect(application.documents[0].storageKey).toBeUndefined();

    // Duplicate email & duplicate Employee ID blocked
    const dupEmailRes = await submitEmployeeApp({ employeeId: 'PWD-888' });
    expect(dupEmailRes.status).toBe(409);

    const dupEmpIdRes = await submitEmployeeApp({ email: 'other@city.gov', employeeId: 'PWD-101' });
    expect(dupEmpIdRes.status).toBe(409);

    // PENDING applicant cannot access citizen or employee complaint APIs
    const listReportsRes = await request(app)
      .get('/api/v1/reports')
      .set('Authorization', `Bearer ${pendingToken}`);
    expect(listReportsRes.status).toBe(403);

    const createReportRes = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({
        title: 'Blocked report',
        description: 'Pending staff must not submit reports',
        category: 'POTHOLE',
        location: { address: 'Main Rd' }
      });
    expect(createReportRes.status).toBe(403);

    const deptStatsRes = await request(app)
      .get('/api/v1/sla/department-stats')
      .set('Authorization', `Bearer ${pendingToken}`);
    expect(deptStatsRes.status).toBe(403);

    // Non-admin cannot view admin applications or applicant documents
    const citizenListApps = await request(app)
      .get('/api/v1/admin/department-employee-applications')
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(citizenListApps.status).toBe(403);

    const docId = application.documents[0]._id;
    const citizenDocAccess = await request(app)
      .get(`/api/v1/admin/department-employee-applications/${application._id}/documents/${docId}`)
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(citizenDocAccess.status).toBe(403);

    const citizenOwnDocSteal = await request(app)
      .get(`/api/v1/department-employee-applications/me/documents/${docId}`)
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(citizenOwnDocSteal.status).toBe(404);
  });

  test('2. Admin document verification, rejection, applicant editing & resubmission history, and approval', async () => {
    const submitRes = await submitEmployeeApp();
    const { application, token: applicantToken } = submitRes.body.data;
    const docId = application.documents[0]._id;

    // Admin lists PENDING applications & securely downloads verification document
    const adminList = await request(app)
      .get('/api/v1/admin/department-employee-applications?status=PENDING')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.applications.length).toBe(1);

    const adminDocRes = await request(app)
      .get(`/api/v1/admin/department-employee-applications/${application._id}/documents/${docId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDocRes.status).toBe(200);
    expect(adminDocRes.headers['content-type']).toMatch(/application\/pdf/);
    expect(adminDocRes.headers['x-content-type-options']).toBe('nosniff');

    // Rejection requires a clear reason
    const missingReasonReject = await request(app)
      .patch(`/api/v1/admin/department-employee-applications/${application._id}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rejectionReason: 'no' });
    expect(missingReasonReject.status).toBe(400);

    // Admin rejects application
    const rejectRes = await request(app)
      .patch(`/api/v1/admin/department-employee-applications/${application._id}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        rejectionReason: 'Please upload a clearer photo of your official PWD ID badge.',
        adminRemarks: 'Blurry scan'
      });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.application.status).toBe(ApplicationStatus.REJECTED);

    // Rejected applicant still blocked from operational report APIs
    const blockedReports = await request(app)
      .get('/api/v1/reports')
      .set('Authorization', `Bearer ${applicantToken}`);
    expect(blockedReports.status).toBe(403);

    // Rejected applicant corrects & resubmits with new JPEG attachment -> returns to PENDING with history
    const resubmitRes = await request(app)
      .post('/api/v1/department-employee-applications/me/resubmit')
      .set('Authorization', `Bearer ${applicantToken}`)
      .field('designation', 'Senior Road Engineer')
      .field('keepDocumentIds', JSON.stringify([]))
      .field('documentTypes', JSON.stringify(['EMPLOYEE_ID_CARD']))
      .attach('documents', VALID_JPEG_BUFFER, {
        filename: 'clear-id.jpg',
        contentType: 'image/jpeg'
      });
    expect(resubmitRes.status).toBe(200);
    const resubmittedApp = resubmitRes.body.data.application;
    expect(resubmittedApp.status).toBe(ApplicationStatus.PENDING);
    expect(resubmittedApp.revisionNumber).toBe(2);
    expect(resubmittedApp.resubmittedAt).toBeTruthy();
    expect(resubmittedApp.history.some((h) => h.action === 'REJECTED')).toBe(true);
    expect(resubmittedApp.history.some((h) => h.action === 'RESUBMITTED')).toBe(true);

    // Admin approves resubmitted application
    const approveRes = await request(app)
      .patch(`/api/v1/admin/department-employee-applications/${application._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ adminRemarks: 'Verified revised ID card.' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.application.status).toBe(ApplicationStatus.APPROVED);

    // Double approval attempt is prevented with 409 Conflict
    const doubleApprove = await request(app)
      .patch(`/api/v1/admin/department-employee-applications/${application._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(doubleApprove.status).toBe(409);

    // Re-login after approval grants DEPARTMENT_EMPLOYEE role & department
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'vikram@city.gov', password: 'StaffPass123!' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.role).toBe(UserRoles.DEPARTMENT_EMPLOYEE);
    expect(loginRes.body.data.user.department.code).toBe('PWD');
  });

  test('3. Department-wide visibility, cross-department 403 isolation, employee workflow, notes, evidence, SLA & notifications', async () => {
    // Submit and approve two PWD employees (Emp A & Emp B) and one WSS employee (Emp C)
    const appA = await submitEmployeeApp({
      fullName: 'PWD Emp A',
      email: 'empa@pwd.gov',
      employeeId: 'PWD-A1',
      deptId: pwdDept._id.toString()
    });
    const appB = await submitEmployeeApp({
      fullName: 'PWD Emp B',
      email: 'empb@pwd.gov',
      employeeId: 'PWD-B1',
      deptId: pwdDept._id.toString()
    });
    const appC = await submitEmployeeApp({
      fullName: 'WSS Emp C',
      email: 'empc@wss.gov',
      employeeId: 'WSS-C1',
      deptId: wssDept._id.toString()
    });

    await request(app)
      .patch(`/api/v1/admin/department-employee-applications/${appA.body.data.application._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    await request(app)
      .patch(`/api/v1/admin/department-employee-applications/${appB.body.data.application._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    await request(app)
      .patch(`/api/v1/admin/department-employee-applications/${appC.body.data.application._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    const empALogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'empa@pwd.gov', password: 'StaffPass123!' });
    const empBLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'empb@pwd.gov', password: 'StaffPass123!' });
    const empCLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'empc@wss.gov', password: 'StaffPass123!' });

    const empAId = empALogin.body.data.user._id;
    const empAToken = empALogin.body.data.token;
    const empBToken = empBLogin.body.data.token;
    const empCToken = empCLogin.body.data.token;

    // Citizen submits two complaints; Admin verifies first one & assigns to PWD + Emp A
    const rep1Res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({
        title: 'Highway Pothole Hazard',
        description: 'Large pothole near Main Highway junction',
        category: 'POTHOLE',
        priority: 'HIGH',
        location: { address: 'Main Highway Junction', latitude: 23.22, longitude: 72.64 }
      });
    const rep1Id = rep1Res.body.data.report._id;

    const rep2Res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({
        title: 'Unverified Streetlight',
        description: 'Streetlight flickering near park gate',
        category: 'STREETLIGHT',
        location: { address: 'Park Gate', latitude: 23.21, longitude: 72.63 }
      });
    const rep2Id = rep2Res.body.data.report._id;

    // Admin transitions rep1 -> UNDER_REVIEW -> VERIFIED -> ASSIGNED (to PWD + Emp A)
    await request(app)
      .patch(`/api/v1/reports/${rep1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'UNDER_REVIEW' });
    await request(app)
      .patch(`/api/v1/reports/${rep1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'VERIFIED' });

    const assignRes = await request(app)
      .patch(`/api/v1/reports/${rep1Id}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        departmentId: pwdDept._id.toString(),
        assignedEmployeeId: empAId
      });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.data.report.assignedEmployee._id).toBe(empAId);
    expect(assignRes.body.data.report.assignedWorker).toBe('PWD Emp A');

    // Assignment notification delivered to Emp A
    const empANotifs = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${empAToken}`);
    expect(empANotifs.body.data.notifications.some((n) => n.report?._id === rep1Id)).toBe(true);

    // BOTH Emp A and Emp B (both in PWD) can see rep1 in list, map, and details; citizen email omitted
    for (const token of [empAToken, empBToken]) {
      const listRes = await request(app)
        .get(`/api/v1/reports?department=${wssDept._id}`) // Attempting department override must be ignored
        .set('Authorization', `Bearer ${token}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.reports.map((r) => r._id)).toEqual([rep1Id]);
      expect(listRes.body.data.reports[0].citizen.email).toBeUndefined();

      const mapRes = await request(app)
        .get('/api/v1/reports/map')
        .set('Authorization', `Bearer ${token}`);
      expect(mapRes.status).toBe(200);
      expect(mapRes.body.data.reports.map((r) => r._id)).toEqual([rep1Id]);

      const detailRes = await request(app)
        .get(`/api/v1/reports/${rep1Id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.report.citizen.email).toBeUndefined();
      expect(detailRes.body.data.report.sla.deadlineAt).toBeTruthy();
    }

    // Cross-department Emp C (WSS) is blocked from PWD report (403) and sees empty WSS queue
    const wssList = await request(app)
      .get('/api/v1/reports')
      .set('Authorization', `Bearer ${empCToken}`);
    expect(wssList.status).toBe(200);
    expect(wssList.body.data.reports).toEqual([]);

    const wssDetail403 = await request(app)
      .get(`/api/v1/reports/${rep1Id}`)
      .set('Authorization', `Bearer ${empCToken}`);
    expect(wssDetail403.status).toBe(403);

    const wssSla403 = await request(app)
      .get(`/api/v1/sla/reports/${rep1Id}`)
      .set('Authorization', `Bearer ${empCToken}`);
    expect(wssSla403.status).toBe(403);

    // Emp A cannot triage unassigned report or modify Admin-only SLA config
    const empTriage403 = await request(app)
      .patch(`/api/v1/reports/${rep2Id}/status`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'UNDER_REVIEW' });
    expect(empTriage403.status).toBe(403);

    const empSlaConfig403 = await request(app)
      .patch('/api/v1/sla/config')
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ atRiskThresholdPercent: 10 });
    expect(empSlaConfig403.status).toBe(403);

    const empRecalc403 = await request(app)
      .post('/api/v1/sla/recalculate')
      .set('Authorization', `Bearer ${empAToken}`)
      .send({});
    expect(empRecalc403.status).toBe(403);

    // Emp A can read SLA details & department stats
    const empSlaDetails = await request(app)
      .get(`/api/v1/sla/reports/${rep1Id}`)
      .set('Authorization', `Bearer ${empAToken}`);
    expect(empSlaDetails.status).toBe(200);

    const empDeptStats = await request(app)
      .get('/api/v1/sla/department-stats')
      .set('Authorization', `Bearer ${empAToken}`);
    expect(empDeptStats.status).toBe(200);
    expect(empDeptStats.body.data.stats.assignedCount).toBe(1);

    // Discussion: Emp A posts INTERNAL note & PUBLIC reply; Citizen never sees INTERNAL note
    const internalNoteRes = await request(app)
      .post(`/api/v1/reports/${rep1Id}/comments`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ body: 'Crew dispatched with cold-mix asphalt.', visibility: 'INTERNAL' });
    expect(internalNoteRes.status).toBe(201);

    const publicReplyRes = await request(app)
      .post(`/api/v1/reports/${rep1Id}/comments`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ body: 'Our PWD crew is heading to the site now.', visibility: 'PUBLIC' });
    expect(publicReplyRes.status).toBe(201);

    const citizenComments = await request(app)
      .get(`/api/v1/reports/${rep1Id}/comments`)
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(citizenComments.status).toBe(200);
    expect(citizenComments.body.data.comments.length).toBe(1);
    expect(citizenComments.body.data.comments[0].visibility).toBe('PUBLIC');

    const empComments = await request(app)
      .get(`/api/v1/reports/${rep1Id}/comments`)
      .set('Authorization', `Bearer ${empBToken}`);
    expect(empComments.body.data.comments.length).toBe(2);

    // Employee uploads COMPLETION evidence; deletion stays Admin-only
    const uploadSpy = jest
      .spyOn(cloudinaryService, 'uploadImageStream')
      .mockResolvedValue({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/fixmystreet/evidence/pwd-done.jpg',
        public_id: 'fixmystreet/evidence/pwd-done'
      });

    const evRes = await request(app)
      .post(`/api/v1/reports/${rep1Id}/evidence`)
      .set('Authorization', `Bearer ${empAToken}`)
      .field('evidenceType', 'COMPLETION')
      .field('visibility', 'PUBLIC')
      .field('caption', 'Pothole resurfaced')
      .attach('evidence', VALID_JPEG_BUFFER, {
        filename: 'done.jpg',
        contentType: 'image/jpeg'
      });
    expect(evRes.status).toBe(201);
    const evId = evRes.body.data.evidence._id;

    const empDeleteEv403 = await request(app)
      .delete(`/api/v1/reports/${rep1Id}/evidence/${evId}`)
      .set('Authorization', `Bearer ${empAToken}`);
    expect(empDeleteEv403.status).toBe(403);
    uploadSpy.mockRestore();

    // Emp A performs allowed transitions ASSIGNED -> IN_PROGRESS -> RESOLVED
    const startWork = await request(app)
      .patch(`/api/v1/reports/${rep1Id}/status`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'IN_PROGRESS' });
    expect(startWork.status).toBe(200);
    expect(startWork.body.data.report.status).toBe('IN_PROGRESS');

    const resolveWork = await request(app)
      .patch(`/api/v1/reports/${rep1Id}/status`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'RESOLVED', resolutionNotes: 'Resurfaced and leveled.' });
    expect(resolveWork.status).toBe(200);
    expect(resolveWork.body.data.report.status).toBe('RESOLVED');
    expect(resolveWork.body.data.report.sla.resolvedWithinSla).toBe(true);

    const resolveLog = await ActivityLog.findOne({ report: rep1Id, eventType: 'REPORT_RESOLVED' });
    expect(resolveLog.actorType).toBe(ActorTypes.DEPARTMENT_EMPLOYEE);

    // Admin staff management: suspend Emp B -> Emp B immediately loses API access (401)
    const suspendRes = await request(app)
      .patch(`/api/v1/admin/department-employees/${empBLogin.body.data.user._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(suspendRes.status).toBe(200);

    const suspendedAttempt = await request(app)
      .get('/api/v1/reports')
      .set('Authorization', `Bearer ${empBToken}`);
    expect(suspendedAttempt.status).toBe(401);
  });
});
