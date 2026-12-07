const { z } = require('zod');
const { ApplicationStatus, DocumentTypes } = require('./employee-application.model');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const phoneRegex = /^\+?[0-9\s\-()]{7,20}$/;

function parseJsonArrayField(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [trimmed];
    }
  }
  return undefined;
}

const documentTypesField = z.preprocess(
  parseJsonArrayField,
  z.array(z.nativeEnum(DocumentTypes)).optional()
);

const keepDocumentIdsField = z.preprocess(
  parseJsonArrayField,
  z.array(z.string().regex(objectIdRegex, 'Invalid document ID')).optional()
);

const applyEmployeeSchema = z
  .object({
    fullName: z
      .string({ required_error: 'Full name is required' })
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(100, 'Full name cannot exceed 100 characters'),
    email: z
      .string({ required_error: 'Email address is required' })
      .trim()
      .email('Please enter a valid email address')
      .toLowerCase(),
    phone: z
      .string({ required_error: 'Phone number is required' })
      .trim()
      .regex(phoneRegex, 'Please enter a valid phone number (7–20 digits)'),
    password: z
      .string({ required_error: 'Password is required' })
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password cannot exceed 128 characters'),
    confirmPassword: z
      .string({ required_error: 'Please confirm your password' })
      .min(1, 'Please confirm your password'),
    employeeId: z
      .string({ required_error: 'Employee ID is required' })
      .trim()
      .min(2, 'Employee ID must be at least 2 characters')
      .max(50, 'Employee ID cannot exceed 50 characters'),
    designation: z
      .string({ required_error: 'Designation is required' })
      .trim()
      .min(2, 'Designation must be at least 2 characters')
      .max(100, 'Designation cannot exceed 100 characters'),
    requestedDepartment: z
      .string({ required_error: 'Department selection is required' })
      .trim()
      .regex(objectIdRegex, 'Invalid department ID'),
    documentTypes: documentTypesField
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Password and confirmation do not match',
    path: ['confirmPassword']
  });

const updateApplicationFields = {
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100, 'Full name cannot exceed 100 characters')
    .optional(),
  phone: z
    .string()
    .trim()
    .regex(phoneRegex, 'Please enter a valid phone number (7–20 digits)')
    .optional(),
  employeeId: z
    .string()
    .trim()
    .min(2, 'Employee ID must be at least 2 characters')
    .max(50, 'Employee ID cannot exceed 50 characters')
    .optional(),
  designation: z
    .string()
    .trim()
    .min(2, 'Designation must be at least 2 characters')
    .max(100, 'Designation cannot exceed 100 characters')
    .optional(),
  requestedDepartment: z
    .string()
    .trim()
    .regex(objectIdRegex, 'Invalid department ID')
    .optional(),
  keepDocumentIds: keepDocumentIdsField,
  documentTypes: documentTypesField
};

const updateApplicationSchema = z.object(updateApplicationFields).strict();
const resubmitApplicationSchema = z.object(updateApplicationFields).strict();

const listAdminApplicationsQuerySchema = z
  .object({
    status: z.nativeEnum(ApplicationStatus).optional(),
    department: z.string().regex(objectIdRegex, 'Invalid department ID').optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(20)
  })
  .strict();

const approveApplicationSchema = z
  .object({
    adminRemarks: z.string().trim().max(500, 'Admin remarks cannot exceed 500 characters').optional()
  })
  .strict();

const rejectApplicationSchema = z
  .object({
    rejectionReason: z
      .string({ required_error: 'Rejection reason is required' })
      .trim()
      .min(5, 'Rejection reason must be at least 5 characters')
      .max(500, 'Rejection reason cannot exceed 500 characters'),
    adminRemarks: z.string().trim().max(500, 'Admin remarks cannot exceed 500 characters').optional()
  })
  .strict();

const listAdminEmployeesQuerySchema = z
  .object({
    department: z.string().regex(objectIdRegex, 'Invalid department ID').optional(),
    isActive: z.enum(['true', 'false']).optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(25)
  })
  .strict();

const updateEmployeeAccessSchema = z
  .object({
    isActive: z.boolean({ required_error: 'isActive boolean status is required' }),
    adminRemarks: z.string().trim().max(500).optional()
  })
  .strict();

module.exports = {
  applyEmployeeSchema,
  updateApplicationSchema,
  resubmitApplicationSchema,
  listAdminApplicationsQuerySchema,
  approveApplicationSchema,
  rejectApplicationSchema,
  listAdminEmployeesQuerySchema,
  updateEmployeeAccessSchema
};
