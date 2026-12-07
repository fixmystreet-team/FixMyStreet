const mongoose = require('mongoose');
const { IssueReport } = require('../reports/report.model');
const { ReportStatus } = require('../reports/report.workflow');

class AnalyticsRepository {
  /**
   * Build safe MongoDB $match query from validated analytics filters.
   */
  buildMatchQuery(filters = {}) {
    const { startDate, endDate, category, status, priority, department } = filters;
    const match = {};

    if (category) match.category = category;
    if (status) match.status = status;
    if (priority) match.priority = priority;
    if (department) {
      match.assignedDepartment = new mongoose.Types.ObjectId(department);
    }

    if (startDate || endDate) {
      match.createdAt = {};
      if (startDate) {
        match.createdAt.$gte = new Date(startDate);
      }
      if (endDate) {
        match.createdAt.$lte = /^\d{4}-\d{2}-\d{2}$/.test(endDate)
          ? new Date(`${endDate}T23:59:59.999Z`)
          : new Date(endDate);
      }
    }

    return match;
  }

  /**
   * Run a single multi-facet aggregation pipeline for overview analytics without exposing PII.
   */
  async aggregateOverview(matchQuery = {}) {
    const resolvedTimestampExpr = { $ifNull: ['$sla.resolvedAt', '$updatedAt'] };
    const resolutionHoursExpr = {
      $max: [
        0,
        {
          $divide: [{ $subtract: [resolvedTimestampExpr, '$createdAt'] }, 3600000]
        }
      ]
    };

    const [facetResult] = await IssueReport.aggregate([
      { $match: matchQuery },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                totalReports: { $sum: 1 },
                pendingReports: {
                  $sum: {
                    $cond: [{ $in: ['$status', [ReportStatus.SUBMITTED, ReportStatus.UNDER_REVIEW]] }, 1, 0]
                  }
                },
                verifiedReports: {
                  $sum: { $cond: [{ $eq: ['$status', ReportStatus.VERIFIED] }, 1, 0] }
                },
                inProgressReports: {
                  $sum: {
                    $cond: [{ $in: ['$status', [ReportStatus.ASSIGNED, ReportStatus.IN_PROGRESS]] }, 1, 0]
                  }
                },
                resolvedReports: {
                  $sum: { $cond: [{ $eq: ['$status', ReportStatus.RESOLVED] }, 1, 0] }
                },
                rejectedReports: {
                  $sum: { $cond: [{ $eq: ['$status', ReportStatus.REJECTED] }, 1, 0] }
                }
              }
            }
          ],
          byStatus: [
            { $group: { _id: '$status', count: { $sum: 1 } } }
          ],
          byCategory: [
            { $group: { _id: '$category', count: { $sum: 1 } } }
          ],
          byPriority: [
            {
              $group: {
                _id: { $ifNull: ['$priority', 'MEDIUM'] },
                count: { $sum: 1 }
              }
            }
          ],
          byDepartment: [
            {
              $lookup: {
                from: 'departments',
                localField: 'assignedDepartment',
                foreignField: '_id',
                pipeline: [{ $project: { _id: 1, name: 1, code: 1 } }],
                as: 'dept'
              }
            },
            {
              $addFields: {
                deptDoc: { $arrayElemAt: ['$dept', 0] }
              }
            },
            {
              $group: {
                _id: { $ifNull: ['$deptDoc._id', null] },
                name: { $first: { $ifNull: ['$deptDoc.name', 'Unassigned'] } },
                code: { $first: { $ifNull: ['$deptDoc.code', 'NONE'] } },
                total: { $sum: 1 },
                open: {
                  $sum: {
                    $cond: [{ $in: ['$status', [ReportStatus.RESOLVED, ReportStatus.REJECTED]] }, 0, 1]
                  }
                },
                resolved: {
                  $sum: { $cond: [{ $eq: ['$status', ReportStatus.RESOLVED] }, 1, 0] }
                },
                resolvedWithinSla: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $eq: ['$status', ReportStatus.RESOLVED] },
                          { $eq: ['$sla.resolvedWithinSla', true] }
                        ]
                      },
                      1,
                      0
                    ]
                  }
                },
                resolvedAfterSla: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $eq: ['$status', ReportStatus.RESOLVED] },
                          { $eq: ['$sla.resolvedWithinSla', false] }
                        ]
                      },
                      1,
                      0
                    ]
                  }
                },
                avgResolutionHours: {
                  $avg: {
                    $cond: [
                      { $eq: ['$status', ReportStatus.RESOLVED] },
                      resolutionHoursExpr,
                      null
                    ]
                  }
                }
              }
            },
            { $sort: { total: -1, name: 1 } }
          ],
          resolutionStats: [
            { $match: { status: ReportStatus.RESOLVED } },
            {
              $group: {
                _id: null,
                totalResolved: { $sum: 1 },
                avgResolutionHours: { $avg: resolutionHoursExpr },
                fastestResolutionHours: { $min: resolutionHoursExpr },
                slowestResolutionHours: { $max: resolutionHoursExpr },
                resolvedWithinExpectedTime: {
                  $sum: { $cond: [{ $eq: ['$sla.resolvedWithinSla', true] }, 1, 0] }
                },
                resolvedAfterExpectedTime: {
                  $sum: { $cond: [{ $eq: ['$sla.resolvedWithinSla', false] }, 1, 0] }
                }
              }
            }
          ],
          monthlySubmitted: [
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
                count: { $sum: 1 }
              }
            },
            { $sort: { _id: 1 } }
          ],
          monthlyResolved: [
            { $match: { status: ReportStatus.RESOLVED } },
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m', date: resolvedTimestampExpr } },
                count: { $sum: 1 }
              }
            },
            { $sort: { _id: 1 } }
          ]
        }
      }
    ]);

    return facetResult || {
      totals: [],
      byStatus: [],
      byCategory: [],
      byPriority: [],
      byDepartment: [],
      resolutionStats: [],
      monthlySubmitted: [],
      monthlyResolved: []
    };
  }

  /**
   * Lightweight non-PII projection for live SLA calculation across filtered reports.
   */
  async findReportsForSlaAnalytics(matchQuery = {}, limit = 5000) {
    return IssueReport.find(matchQuery)
      .limit(limit)
      .select('_id status priority assignedDepartment sla')
      .populate('assignedDepartment', 'name code')
      .lean();
  }

  /**
   * Bounded projection for operational CSV export (strictly excludes citizen PII and internal notes).
   */
  async findReportsForExport(matchQuery = {}, limit = 1000) {
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 1000, 1), 5000);
    return IssueReport.find(matchQuery)
      .sort({ createdAt: -1 })
      .limit(safeLimit)
      .select('_id title category status priority assignedDepartment createdAt updatedAt sla')
      .populate('assignedDepartment', 'name code')
      .lean();
  }
}

module.exports = new AnalyticsRepository();
module.exports.AnalyticsRepository = AnalyticsRepository;
