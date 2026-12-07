const bcrypt = require('bcryptjs');
const { connectDatabase, disconnectDatabase } = require('./db');
const { User, UserRoles, EmployeeAccountStatuses } = require('../modules/users/user.model');
const { Department } = require('../modules/departments/department.model');
const {
  DepartmentEmployeeApplication,
  ApplicationStatus,
  DocumentTypes
} = require('../modules/employee-applications/employee-application.model');
const { IssueReport, IssueCategories, ReportPriority, SlaStatus } = require('../modules/reports/report.model');
const { Notification, NotificationEvents } = require('../modules/notifications/notification.model');
const { ReportStatus } = require('../modules/reports/report.workflow');
const slaService = require('../modules/sla/sla.service');

async function seedDatabase() {
  // Hard production guard: Seeding is permanently prohibited in production to prevent destructive data loss.
  // Never depend on environment variable overrides for destructive operations in production.
  if (process.env.NODE_ENV === 'production') {
    const errorMsg = '[FATAL SECURITY GUARD] Database seeding is permanently disabled in production environments.';
    console.error(errorMsg);
    throw new Error(errorMsg);
  }

  await connectDatabase();
  console.log('[Seed] Seeding demo data for FixMyStreet...');

  // Clear existing demo collections
  await User.deleteMany({});
  await Department.deleteMany({});
  await DepartmentEmployeeApplication.deleteMany({});
  await IssueReport.deleteMany({});
  await Notification.deleteMany({});

  // 1. Seed Departments
  const departments = await Department.insertMany([
    { name: 'Public Works Department', code: 'PWD', description: 'Roads, pavements, potholes, bridges', contactEmail: 'pwd@city.gov' },
    { name: 'Sanitation & Waste Management', code: 'SWM', description: 'Garbage accumulation, litter bins, dumping', contactEmail: 'sanitation@city.gov' },
    { name: 'Electrical & Streetlighting', code: 'ELEC', description: 'Streetlights, exposed cables, junction boxes', contactEmail: 'electrical@city.gov' },
    { name: 'Water Supply & Sewerage', code: 'WSS', description: 'Pipeline leakages, drainage overflows, sewer blockages', contactEmail: 'water@city.gov' }
  ]);
  const [pwd, swm, elec, wss] = departments;

  // 2. Seed Users (Admin + Citizen)
  const salt = await bcrypt.genSalt(10);
  const adminPassword = await bcrypt.hash('admin123', salt);
  const citizenPassword = await bcrypt.hash('password123', salt);

  const admin = await User.create({
    name: 'Municipal Admin Officer',
    email: 'admin@fixmystreet.gov',
    password: adminPassword,
    role: UserRoles.ADMIN
  });

  const citizen = await User.create({
    name: 'Ramesh Patel',
    email: 'citizen@fixmystreet.local',
    password: citizenPassword,
    role: UserRoles.CITIZEN
  });

  // 2b. Seed Approved Department Employees (PWD & WSS) + Sample Pending/Rejected Applications
  const staffPassword = await bcrypt.hash('employee123', salt);

  const pwdEmployee = await User.create({
    name: 'Vikram Desai',
    email: 'pwd.employee@fixmystreet.gov',
    phone: '+91 9825001101',
    password: staffPassword,
    role: UserRoles.DEPARTMENT_EMPLOYEE,
    department: pwd._id,
    employeeId: 'PWD-101',
    designation: 'Senior Road Maintenance Engineer',
    employeeStatus: EmployeeAccountStatuses.APPROVED,
    isActive: true
  });

  const wssEmployee = await User.create({
    name: 'Meera Joshi',
    email: 'wss.employee@fixmystreet.gov',
    phone: '+91 9825002202',
    password: staffPassword,
    role: UserRoles.DEPARTMENT_EMPLOYEE,
    department: wss._id,
    employeeId: 'WSS-204',
    designation: 'Water Distribution Supervisor',
    employeeStatus: EmployeeAccountStatuses.APPROVED,
    isActive: true
  });

  const pendingApplicant = await User.create({
    name: 'Arjun Mehta',
    email: 'pending.employee@fixmystreet.local',
    phone: '+91 9825003303',
    password: staffPassword,
    role: UserRoles.CITIZEN,
    department: null,
    employeeId: 'SWM-309',
    designation: 'Sanitation Inspector',
    employeeStatus: EmployeeAccountStatuses.PENDING,
    isActive: true
  });

  const rejectedApplicant = await User.create({
    name: 'Kavita Shah',
    email: 'rejected.employee@fixmystreet.local',
    phone: '+91 9825004404',
    password: staffPassword,
    role: UserRoles.CITIZEN,
    department: null,
    employeeId: 'ELEC-412',
    designation: 'Electrical Technician',
    employeeStatus: EmployeeAccountStatuses.REJECTED,
    isActive: true
  });

  const seedTime = new Date();
  await DepartmentEmployeeApplication.create([
    {
      applicant: pwdEmployee._id,
      fullName: pwdEmployee.name,
      email: pwdEmployee.email,
      phone: pwdEmployee.phone,
      employeeId: pwdEmployee.employeeId,
      designation: pwdEmployee.designation,
      requestedDepartment: pwd._id,
      status: ApplicationStatus.APPROVED,
      reviewedBy: admin._id,
      reviewedAt: seedTime,
      adminRemarks: 'Verified municipal appointment credentials.',
      documents: [],
      submittedAt: seedTime,
      revisionNumber: 1,
      history: []
    },
    {
      applicant: wssEmployee._id,
      fullName: wssEmployee.name,
      email: wssEmployee.email,
      phone: wssEmployee.phone,
      employeeId: wssEmployee.employeeId,
      designation: wssEmployee.designation,
      requestedDepartment: wss._id,
      status: ApplicationStatus.APPROVED,
      reviewedBy: admin._id,
      reviewedAt: seedTime,
      adminRemarks: 'Verified WSS engineering credentials.',
      documents: [],
      submittedAt: seedTime,
      revisionNumber: 1,
      history: []
    },
    {
      applicant: pendingApplicant._id,
      fullName: pendingApplicant.name,
      email: pendingApplicant.email,
      phone: pendingApplicant.phone,
      employeeId: pendingApplicant.employeeId,
      designation: pendingApplicant.designation,
      requestedDepartment: swm._id,
      status: ApplicationStatus.PENDING,
      documents: [
        {
          documentType: DocumentTypes.EMPLOYEE_ID_CARD,
          originalFilename: 'demo-swm-id.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 1024,
          storageKey: 'demo-seed-placeholder-1.pdf',
          uploadedAt: seedTime
        }
      ],
      submittedAt: seedTime,
      revisionNumber: 1,
      history: []
    },
    {
      applicant: rejectedApplicant._id,
      fullName: rejectedApplicant.name,
      email: rejectedApplicant.email,
      phone: rejectedApplicant.phone,
      employeeId: rejectedApplicant.employeeId,
      designation: rejectedApplicant.designation,
      requestedDepartment: elec._id,
      status: ApplicationStatus.REJECTED,
      rejectionReason: 'Submitted staff ID image was illegible; please upload a clear copy.',
      reviewedBy: admin._id,
      reviewedAt: seedTime,
      documents: [],
      submittedAt: seedTime,
      revisionNumber: 1,
      history: []
    }
  ]);

  // 3. Seed Sample Reports across Lifecycle with valid initial SLA assignments
  const now = new Date();
  const devOverdueCreatedAt = new Date(now.getTime() - 72 * 60 * 60 * 1000); // 72h ago for dev breach demo

  const r1Sla = await slaService.buildInitialSla(IssueCategories.POTHOLE, ReportPriority.HIGH, devOverdueCreatedAt);
  const r1 = await IssueReport.create({
    title: 'Deep crater pothole near Bus Station',
    description: 'A 2-foot wide pothole causing severe traffic slowdown and hazard for two-wheelers.',
    category: IssueCategories.POTHOLE,
    priority: ReportPriority.HIGH,
    sla: r1Sla,
    createdAt: devOverdueCreatedAt,
    location: { address: 'Opposite Central Bus Station, Station Road', latitude: 23.2156, longitude: 72.6369 },
    photoUrl: 'https://images.unsplash.com/photo-1515162816999-a0c47dc192f7?w=600&auto=format&fit=crop&q=60',
    status: ReportStatus.IN_PROGRESS,
    citizen: citizen._id,
    assignedDepartment: pwd._id,
    assignedEmployee: pwdEmployee._id,
    assignedWorker: 'Road Repair Crew 04'
  });

  const r2Sla = await slaService.buildInitialSla(IssueCategories.GARBAGE, ReportPriority.MEDIUM, now);
  const r2 = await IssueReport.create({
    title: 'Overflowing commercial waste bin',
    description: 'Dumpster has not been cleared for 4 days, garbage spilling onto walkway.',
    category: IssueCategories.GARBAGE,
    priority: ReportPriority.MEDIUM,
    sla: r2Sla,
    location: { address: 'Market Lane, Sector 7 Commercial Complex', latitude: 23.2201, longitude: 72.6412 },
    photoUrl: 'https://images.unsplash.com/photo-1605600659908-0ef719419d41?w=600&auto=format&fit=crop&q=60',
    status: ReportStatus.SUBMITTED,
    citizen: citizen._id
  });

  const r3Sla = await slaService.buildInitialSla(IssueCategories.STREETLIGHT, ReportPriority.LOW, now);
  const r3 = await IssueReport.create({
    title: 'Broken streetlight outside school gate',
    description: 'Streetlight pole head is broken and unlit, creating a safety hazard for evening students.',
    category: IssueCategories.STREETLIGHT,
    priority: ReportPriority.LOW,
    sla: r3Sla,
    location: { address: 'Gate 3, Navodaya Vidyalaya, Ring Road', latitude: 23.2188, longitude: 72.6321 },
    photoUrl: 'https://images.unsplash.com/photo-1508873696983-2df5293cb32f?w=600&auto=format&fit=crop&q=60',
    status: ReportStatus.VERIFIED,
    citizen: citizen._id
  });

  const r4InitialSla = await slaService.buildInitialSla(IssueCategories.WATER_LEAKAGE, ReportPriority.CRITICAL, now);
  const r4 = await IssueReport.create({
    title: 'Drinking water pipe leakage',
    description: 'Underground potable water pipe ruptured, flooding pedestrian pathway.',
    category: IssueCategories.WATER_LEAKAGE,
    priority: ReportPriority.CRITICAL,
    sla: {
      ...r4InitialSla,
      status: SlaStatus.RESOLVED,
      resolvedAt: now,
      resolvedWithinSla: true
    },
    location: { address: 'Near Water Tank, Block B, Indiranagar', latitude: 23.2132, longitude: 72.6455 },
    photoUrl: 'https://images.unsplash.com/photo-1542013936693-884638332954?w=600&auto=format&fit=crop&q=60',
    status: ReportStatus.RESOLVED,
    citizen: citizen._id,
    assignedDepartment: wss._id,
    assignedEmployee: wssEmployee._id,
    assignedWorker: 'Plumbing Crew B',
    resolutionNotes: 'Pipe joint replaced and pressure tested on 27-Oct-2026. Trench refilled and restored.'
  });

  // 4. Seed Notifications for Citizen
  await Notification.create([
    {
      recipient: citizen._id,
      report: r1._id,
      event: NotificationEvents.REPORT_ASSIGNED,
      title: 'Department Assigned',
      message: `Your report "${r1.title}" has been assigned to the Public Works Department.`
    },
    {
      recipient: citizen._id,
      report: r4._id,
      event: NotificationEvents.REPORT_RESOLVED,
      title: 'Report Resolved',
      message: `Your report "${r4.title}" has been resolved. Notes: Pipe joint replaced and restored.`
    }
  ]);

  console.log('[Seed] Demo data successfully seeded!');
  console.log('--- Admin credentials: admin@fixmystreet.gov / admin123');
  console.log('--- Citizen credentials: citizen@fixmystreet.local / password123');
  console.log('--- PWD Employee credentials: pwd.employee@fixmystreet.gov / employee123');
  console.log('--- WSS Employee credentials: wss.employee@fixmystreet.gov / employee123');
  await disconnectDatabase();
}

if (require.main === module) {
  seedDatabase().catch((err) => {
    console.error('[Seed Error]', err);
    process.exit(1);
  });
}

module.exports = seedDatabase;
