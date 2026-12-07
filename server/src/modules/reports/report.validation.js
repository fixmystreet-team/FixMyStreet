const { z } = require('zod');
const { IssueCategories, ReportPriority, SlaStatus } = require('./report.model');
const { ReportStatus } = require('./report.workflow');

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

function isValidIsoDate(val) {
  if (ISO_DATE_ONLY_REGEX.test(val)) {
    const parsed = new Date(`${val}T00:00:00.000Z`);
    return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === val;
  }
  if (ISO_DATETIME_REGEX.test(val)) {
    return !isNaN(Date.parse(val));
  }
  return false;
}

function hasValidDateOrder(q) {
  if (q.startDate && q.endDate) {
    return new Date(q.startDate).getTime() <= new Date(q.endDate).getTime();
  }
  return true;
}

const dateStringSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Invalid date format. Expected ISO date (YYYY-MM-DD or ISO-8601 timestamp)')
  .optional();

const createReportSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(120, 'Title cannot exceed 120 characters'),
  description: z.string().trim().min(10, 'Description must be at least 10 characters'),
  category: z.nativeEnum(IssueCategories),
  priority: z.nativeEnum(ReportPriority).default(ReportPriority.MEDIUM),
  location: z
    .object({
      address: z.string().trim().min(3, 'Address must be at least 3 characters'),
      latitude: z.number().finite().min(-90).max(90).optional(),
      longitude: z.number().finite().min(-180).max(180).optional()
    })
    .refine(
      (loc) => (loc.latitude === undefined) === (loc.longitude === undefined),
      'Both latitude and longitude must be provided together'
    ),
  photoUrl: z
    .string()
    .url('Photo URL must be a valid URL')
    .optional()
    .or(z.literal(''))
    .refine(
      (url) => !url || !url.includes('res.cloudinary.com'),
      'Direct Cloudinary URLs cannot be submitted directly. Please upload the image file.'
    )
});

const listReportsQuerySchema = z
  .object({
    status: z.nativeEnum(ReportStatus).optional(),
    category: z.nativeEnum(IssueCategories).optional(),
    priority: z.nativeEnum(ReportPriority).optional(),
    slaStatus: z.nativeEnum(SlaStatus).optional(),
    escalationLevel: z.coerce.number().int().min(0).max(10).optional(),
    department: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid department ID').optional(),
    startDate: dateStringSchema,
    endDate: dateStringSchema,
    search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(10)
  })
  .strict()
  .refine(hasValidDateOrder, 'startDate must be before or equal to endDate');

const mapReportsQuerySchema = z
  .object({
    status: z.nativeEnum(ReportStatus).optional(),
    category: z.nativeEnum(IssueCategories).optional(),
    startDate: dateStringSchema,
    endDate: dateStringSchema,
    search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
    north: z.coerce.number().finite().min(-90).max(90).optional(),
    south: z.coerce.number().finite().min(-90).max(90).optional(),
    east: z.coerce.number().finite().min(-180).max(180).optional(),
    west: z.coerce.number().finite().min(-180).max(180).optional(),
    limit: z.coerce.number().int().positive().max(500).default(200)
  })
  .strict()
  .refine(
    (q) => {
      const bounds = [q.north, q.south, q.east, q.west];
      const definedCount = bounds.filter((v) => v !== undefined).length;
      if (definedCount > 0 && definedCount < 4) return false;
      if (definedCount === 4 && (q.south > q.north || q.west > q.east)) return false;
      return true;
    },
    'Invalid geographic bounds: provide north, south, east, west with south <= north and west <= east'
  )
  .refine(hasValidDateOrder, 'startDate must be before or equal to endDate');

const updateStatusSchema = z.object({
  status: z.nativeEnum(ReportStatus),
  rejectionReason: z.string().trim().min(5, 'Rejection reason must be at least 5 characters').optional(),
  resolutionNotes: z.string().trim().optional()
});

const assignDepartmentSchema = z.object({
  departmentId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid department ID'),
  assignedEmployeeId: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid employee ID').optional()
  ),
  assignedWorker: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(2, 'Assigned worker name must be at least 2 characters').optional()
  )
});

module.exports = {
  createReportSchema,
  listReportsQuerySchema,
  mapReportsQuerySchema,
  updateStatusSchema,
  assignDepartmentSchema
};
