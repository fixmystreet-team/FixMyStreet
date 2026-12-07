const { z } = require('zod');
const { CommentVisibility } = require('./comment.model');
const { EvidenceTypes, EvidenceVisibility } = require('./evidence.model');

const listTimelineQuerySchema = z
  .object({
    visibility: z.nativeEnum(CommentVisibility).optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(50)
  })
  .strict();

const listCommentsQuerySchema = z
  .object({
    visibility: z.nativeEnum(CommentVisibility).optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(50)
  })
  .strict();

const createCommentSchema = z
  .object({
    body: z
      .string({ required_error: 'Comment body is required' })
      .trim()
      .min(1, 'Comment cannot be empty')
      .max(2000, 'Comment cannot exceed 2000 characters'),
    visibility: z.nativeEnum(CommentVisibility).optional()
  })
  .strict();

const updateCommentSchema = z
  .object({
    body: z
      .string({ required_error: 'Comment body is required' })
      .trim()
      .min(1, 'Comment cannot be empty')
      .max(2000, 'Comment cannot exceed 2000 characters')
  })
  .strict();

const listEvidenceQuerySchema = z
  .object({
    visibility: z.nativeEnum(EvidenceVisibility).optional(),
    evidenceType: z.nativeEnum(EvidenceTypes).optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(25)
  })
  .strict();

const uploadEvidenceSchema = z
  .object({
    caption: z.string().trim().max(500, 'Caption cannot exceed 500 characters').optional().default(''),
    evidenceType: z.nativeEnum(EvidenceTypes).optional().default(EvidenceTypes.COMPLETION),
    visibility: z.nativeEnum(EvidenceVisibility).optional().default(EvidenceVisibility.PUBLIC)
  })
  .strict();

module.exports = {
  listTimelineQuerySchema,
  listCommentsQuerySchema,
  createCommentSchema,
  updateCommentSchema,
  listEvidenceQuerySchema,
  uploadEvidenceSchema
};
