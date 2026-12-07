const express = require('express');
const departmentService = require('./department.service');
const employeeApplicationService = require('../employee-applications/employee-application.service');
const { authenticate, requireAdmin } = require('../../shared/middleware/auth.middleware');
const validate = require('../../shared/middleware/validate.middleware');
const { createDepartmentSchema } = require('./department.validation');

const router = express.Router();

// Public safe directory (name & code only) for department employee registration form
router.get('/public', async (req, res, next) => {
  try {
    const departments = await departmentService.getAllDepartments();
    res.status(200).json({
      success: true,
      count: departments.length,
      data: {
        departments: departments.map((d) => ({
          _id: d._id,
          name: d.name,
          code: d.code,
          description: d.description || ''
        }))
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/', authenticate, async (req, res, next) => {
  try {
    const departments = await departmentService.getAllDepartments();
    res.status(200).json({
      success: true,
      count: departments.length,
      data: { departments }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/employees', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const employees = await employeeApplicationService.listActiveEmployeesForDepartment(req.params.id);
    res.status(200).json({
      success: true,
      count: employees.length,
      data: { employees }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/', authenticate, requireAdmin, validate(createDepartmentSchema), async (req, res, next) => {
  try {
    const department = await departmentService.createDepartment(req.body);
    res.status(201).json({
      success: true,
      message: 'Department created successfully',
      data: { department }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
