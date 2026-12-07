const { z } = require('zod');
const { IssueCategories, ReportPriority } = require('../reports/report.model');
const { ReportStatus } = require('../reports/report.workflow');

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

const optionalDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Invalid date format. Expected ISO date (YYYY-MM-DD or ISO-8601 timestamp)')
  .optional();

function hasValidDateOrder(q) {
  if (q.startDate && q.endDate) {
    return new Date(q.startDate).getTime() <= new Date(q.endDate).getTime();
  }
  return true;
}

const baseFilterFields = {
  startDate: optionalDateSchema,
  endDate: optionalDateSchema,
  category: z.nativeEnum(IssueCategories).optional(),
  status: z.nativeEnum(ReportStatus).optional(),
  priority: z.nativeEnum(ReportPriority).optional(),
  department: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid department ID').optional()
};

const analyticsFilterQuerySchema = z
  .object(baseFilterFields)
  .strict()
  .refine(hasValidDateOrder, 'startDate must be before or equal to endDate');

const exportCsvQuerySchema = z
  .object({
    ...baseFilterFields,
    limit: z.coerce.number().int().positive().max(5000).default(1000)
  })
  .strict()
  .refine(hasValidDateOrder, 'startDate must be before or equal to endDate');

module.exports = {
  analyticsFilterQuerySchema,
  exportCsvQuerySchema
};
