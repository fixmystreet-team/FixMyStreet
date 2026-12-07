const { IssueReport } = require('./report.model');

class ReportRepository {
  async createReport(reportData) {
    const report = new IssueReport(reportData);
    return report.save();
  }

  async findById(id) {
    return IssueReport.findById(id)
      .populate('citizen', 'name role')
      .populate('assignedDepartment', 'name code')
      .populate('assignedEmployee', 'name employeeId designation department');
  }

  async findReportsPaginated(query = {}, { page = 1, limit = 10 } = {}) {
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [reports, totalCount] = await Promise.all([
      IssueReport.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .populate('citizen', 'name')
        .populate('assignedDepartment', 'name code')
        .populate('assignedEmployee', 'name employeeId designation'),
      IssueReport.countDocuments(query)
    ]);

    return {
      reports,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total: totalCount,
        totalCount,
        pages: Math.ceil(totalCount / safeLimit) || 1,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  async findMapReports(query = {}, { limit = 200 } = {}) {
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 200, 1), 500);

    const [reports, totalMatching] = await Promise.all([
      IssueReport.find(query)
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .select('_id title category status priority location createdAt assignedDepartment assignedEmployee')
        .populate('assignedDepartment', 'name code')
        .populate('assignedEmployee', 'name employeeId designation'),
      IssueReport.countDocuments(query)
    ]);

    return {
      reports,
      totalMatching
    };
  }

  async findByCitizenId(citizenId) {
    return IssueReport.find({ citizen: citizenId })
      .sort({ createdAt: -1 })
      .populate('assignedDepartment', 'name code');
  }

  async findAllReports(filters = {}) {
    const query = {};
    if (filters.status) query.status = filters.status;
    if (filters.category) query.category = filters.category;
    if (filters.department) query.assignedDepartment = filters.department;

    return IssueReport.find(query)
      .sort({ createdAt: -1 })
      .populate('citizen', 'name')
      .populate('assignedDepartment', 'name code');
  }

  async saveReport(reportDocument) {
    return reportDocument.save();
  }

  async countReports(query = {}) {
    return IssueReport.countDocuments(query);
  }
}

module.exports = new ReportRepository();
module.exports.ReportRepository = ReportRepository;
