const { z } = require('zod');
const { IssueCategories, ReportPriority, SlaStatus } = require('../reports/report.model');

const updateSlaConfigSchema = z
  .object({
    categoryTargets: z
      .object({
        POTHOLE: z.coerce.number().int().min(1).max(720).optional(),
        GARBAGE: z.coerce.number().int().min(1).max(720).optional(),
        STREETLIGHT: z.coerce.number().int().min(1).max(720).optional(),
        WATER_LEAKAGE: z.coerce.number().int().min(1).max(720).optional(),
        INFRASTRUCTURE_OTHER: z.coerce.number().int().min(1).max(720).optional()
      })
      .strict()
      .optional(),
    priorityMultipliers: z
      .object({
        LOW: z.coerce.number().min(0.1).max(5).optional(),
        MEDIUM: z.coerce.number().min(0.1).max(5).optional(),
        HIGH: z.coerce.number().min(0.1).max(5).optional(),
        CRITICAL: z.coerce.number().min(0.1).max(5).optional()
      })
      .strict()
      .optional(),
    atRiskThresholdPercent: z.coerce.number().int().min(5).max(80).optional(),
    schedulerIntervalMinutes: z.coerce.number().int().min(1).max(60).optional(),
    escalationPolicy: z
      .array(
        z
          .object({
            level: z.coerce.number().int().min(1).max(10),
            overdueHours: z.coerce.number().min(0).max(720),
            label: z.string().trim().min(2).max(120)
          })
          .strict()
      )
      .min(1)
      .max(5)
      .optional()
  })
  .strict();

const listSlaReportsQuerySchema = z
  .object({
    slaStatus: z.nativeEnum(SlaStatus).optional(),
    escalationLevel: z.coerce.number().int().min(0).max(10).optional(),
    overdueOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    category: z.nativeEnum(IssueCategories).optional(),
    priority: z.nativeEnum(ReportPriority).optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(20)
  })
  .strict();

const listHistoryQuerySchema = z
  .object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(20)
  })
  .strict();

const acknowledgeEscalationSchema = z
  .object({
    note: z.string().trim().min(2, 'Acknowledgement note must be at least 2 characters').max(500).optional()
  })
  .strict();

const recalculateSlaSchema = z
  .object({
    reason: z.string().trim().min(2, 'Reason must be at least 2 characters').max(300).optional()
  })
  .strict()
  .optional()
  .default({});

module.exports = {
  updateSlaConfigSchema,
  listSlaReportsQuerySchema,
  listHistoryQuerySchema,
  acknowledgeEscalationSchema,
  recalculateSlaSchema
};
