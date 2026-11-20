const { z } = require('zod');

const createDepartmentSchema = z.object({
  name: z.string().trim().min(2, 'Department name must be at least 2 characters').max(100, 'Department name cannot exceed 100 characters'),
  code: z.string().trim().min(2, 'Department code must be at least 2 characters').max(10, 'Department code cannot exceed 10 characters').toUpperCase(),
  description: z.string().trim().min(5, 'Description must be at least 5 characters').max(300, 'Description cannot exceed 300 characters').optional(),
  contactEmail: z.string().trim().email('Please provide a valid contact email').optional()
});

module.exports = {
  createDepartmentSchema
};
