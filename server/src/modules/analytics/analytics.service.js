const PDFDocument = require('pdfkit');
const analyticsRepository = require('./analytics.repository');
const { IssueReport, IssueCategories, ReportPriority, SlaStatus } = require('../reports/report.model');
const { ReportStatus } = require('../reports/report.workflow');
const slaService = require('../sla/sla.service');
const { evaluateSlaStatus } = require('../sla/sla.calculator');

const CATEGORY_LABELS = {
  POTHOLE: 'Pothole',
  GARBAGE: 'Garbage',
  STREETLIGHT: 'Streetlight',
  WATER_LEAKAGE: 'Water Leakage',
  INFRASTRUCTURE_OTHER: 'Infrastructure Other'
};

function roundOneDecimal(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return null;
  }
  return Math.round(Number(value) * 10) / 10;
}

function formatMonthLabel(ym) {
  const [yearStr, monthStr] = ym.split('-');
  const d = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 1));
  if (isNaN(d.getTime())) return ym;
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function buildMonthlyTrends(submittedList = [], resolvedList = [], filters = {}) {
  const subMap = new Map(submittedList.map((i) => [i._id, i.count]));
  const resMap = new Map(resolvedList.map((i) => [i._id, i.count]));

  const keys = new Set([...subMap.keys(), ...resMap.keys()]);
  if (filters.startDate) {
    keys.add(new Date(filters.startDate).toISOString().slice(0, 7));
  }
  if (filters.endDate) {
    keys.add(new Date(filters.endDate).toISOString().slice(0, 7));
  }

  if (keys.size === 0) return [];

  const sortedKeys = Array.from(keys).sort();
  const minYm = sortedKeys[0];
  const maxYm = sortedKeys[sortedKeys.length - 1];

  const [startY, startM] = minYm.split('-').map(Number);
  const [endY, endM] = maxYm.split('-').map(Number);

  const months = [];
  let y = startY;
  let m = startM;
  let guard = 0;

  while ((y < endY || (y === endY && m <= endM)) && guard < 36) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    months.push({
      month: ym,
      label: formatMonthLabel(ym),
      submitted: subMap.get(ym) || 0,
      resolved: resMap.get(ym) || 0
    });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }

  return months;
}

function sanitizeCsvCell(value) {
  if (value === null || value === undefined) {
    return '';
  }
  let str = String(value);
  // Neutralize CSV/Spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(str.trimStart())) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

class AnalyticsService {
  constructor(repo = analyticsRepository, slaSvc = slaService) {
    this.repo = repo;
    this.slaService = slaSvc;
  }

  /**
   * Preserved summary endpoint for AdminDashboard top KPI cards.
   */
  async getDashboardSummary() {
    const totalReports = await IssueReport.countDocuments();
    const resolvedReports = await IssueReport.countDocuments({ status: ReportStatus.RESOLVED });
    const inProgressReports = await IssueReport.countDocuments({ status: ReportStatus.IN_PROGRESS });
    const pendingReviewReports = await IssueReport.countDocuments({
      status: { $in: [ReportStatus.SUBMITTED, ReportStatus.UNDER_REVIEW] }
    });

    const statusAggregation = await IssueReport.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);
    const byStatus = {};
    Object.values(ReportStatus).forEach((s) => {
      byStatus[s] = 0;
    });
    statusAggregation.forEach((item) => {
      byStatus[item._id] = item.count;
    });

    const categoryAggregation = await IssueReport.aggregate([
      { $group: { _id: '$category', count: { $sum: 1 } } }
    ]);
    const byCategory = {};
    categoryAggregation.forEach((item) => {
      byCategory[item._id] = item.count;
    });

    const resolutionRate = totalReports > 0 ? Math.round((resolvedReports / totalReports) * 100) : 0;

    return {
      totalReports,
      resolvedReports,
      inProgressReports,
      pendingReviewReports,
      resolutionRate,
      byStatus,
      byCategory
    };
  }

  /**
   * Evaluate SLA compliance metrics across filtered reports using existing SLA config & calculator.
   */
  async computeSlaAnalytics(matchQuery, now = new Date()) {
    const [config, reports] = await Promise.all([
      this.slaService.getConfig(),
      this.repo.findReportsForSlaAnalytics(matchQuery)
    ]);

    const summary = {
      applicableSlaCount: 0,
      unavailableSlaCount: 0,
      onTrackCount: 0,
      atRiskCount: 0,
      breachedCount: 0,
      resolvedCount: 0,
      resolvedWithinSlaCount: 0,
      resolvedOutsideSlaCount: 0,
      complianceRate: null,
      byPriority: [],
      byDepartment: []
    };

    const priorityMap = {};
    Object.values(ReportPriority).forEach((prio) => {
      priorityMap[prio] = {
        priority: prio,
        total: 0,
        onTrack: 0,
        atRisk: 0,
        breached: 0,
        resolved: 0,
        resolvedWithinSla: 0,
        resolvedOutsideSla: 0,
        complianceRate: null
      };
    });

    const deptMap = {};

    for (const report of reports) {
      if (report.status === ReportStatus.REJECTED) {
        continue;
      }

      if (!report.sla || !report.sla.deadlineAt) {
        summary.unavailableSlaCount += 1;
        continue;
      }

      summary.applicableSlaCount += 1;
      const liveStatus = evaluateSlaStatus(report, config, now);

      const prioKey = report.priority || ReportPriority.MEDIUM;
      const prioBucket = priorityMap[prioKey] || priorityMap.MEDIUM;
      prioBucket.total += 1;

      const deptId = report.assignedDepartment?._id
        ? report.assignedDepartment._id.toString()
        : 'unassigned';
      const deptName = report.assignedDepartment?.name || 'Unassigned';
      if (!deptMap[deptId]) {
        deptMap[deptId] = {
          departmentId: deptId === 'unassigned' ? null : deptId,
          departmentName: deptName,
          total: 0,
          onTrack: 0,
          atRisk: 0,
          breached: 0,
          resolved: 0,
          resolvedWithinSla: 0,
          resolvedOutsideSla: 0,
          complianceRate: null
        };
      }
      const deptBucket = deptMap[deptId];
      deptBucket.total += 1;

      if (liveStatus === SlaStatus.ON_TRACK) {
        summary.onTrackCount += 1;
        prioBucket.onTrack += 1;
        deptBucket.onTrack += 1;
      } else if (liveStatus === SlaStatus.AT_RISK) {
        summary.atRiskCount += 1;
        prioBucket.atRisk += 1;
        deptBucket.atRisk += 1;
      } else if (liveStatus === SlaStatus.BREACHED) {
        summary.breachedCount += 1;
        prioBucket.breached += 1;
        deptBucket.breached += 1;
      } else if (liveStatus === SlaStatus.RESOLVED) {
        summary.resolvedCount += 1;
        prioBucket.resolved += 1;
        deptBucket.resolved += 1;

        if (report.sla.resolvedWithinSla === true) {
          summary.resolvedWithinSlaCount += 1;
          prioBucket.resolvedWithinSla += 1;
          deptBucket.resolvedWithinSla += 1;
        } else if (report.sla.resolvedWithinSla === false) {
          summary.resolvedOutsideSlaCount += 1;
          prioBucket.resolvedOutsideSla += 1;
          deptBucket.resolvedOutsideSla += 1;
        }
      }
    }

    const totalEvaluatedResolved = summary.resolvedWithinSlaCount + summary.resolvedOutsideSlaCount;
    summary.complianceRate =
      totalEvaluatedResolved > 0
        ? Math.round((summary.resolvedWithinSlaCount / totalEvaluatedResolved) * 100)
        : null;

    summary.byPriority = Object.values(priorityMap).map((b) => {
      const denom = b.resolvedWithinSla + b.resolvedOutsideSla;
      return {
        ...b,
        complianceRate: denom > 0 ? Math.round((b.resolvedWithinSla / denom) * 100) : null
      };
    });

    summary.byDepartment = Object.values(deptMap)
      .map((b) => {
        const denom = b.resolvedWithinSla + b.resolvedOutsideSla;
        return {
          ...b,
          complianceRate: denom > 0 ? Math.round((b.resolvedWithinSla / denom) * 100) : null
        };
      })
      .sort((a, b) => b.total - a.total || a.departmentName.localeCompare(b.departmentName));

    return summary;
  }

  /**
   * Full filtered analytics dataset combining MongoDB aggregation pipelines and live SLA analytics.
   */
  async getAdvancedAnalytics(filters = {}) {
    const matchQuery = this.repo.buildMatchQuery(filters);
    const [agg, slaAnalytics] = await Promise.all([
      this.repo.aggregateOverview(matchQuery),
      this.computeSlaAnalytics(matchQuery)
    ]);

    const t = agg.totals[0] || {
      totalReports: 0,
      pendingReports: 0,
      verifiedReports: 0,
      inProgressReports: 0,
      resolvedReports: 0,
      rejectedReports: 0
    };

    const resStats = agg.resolutionStats[0] || {
      totalResolved: 0,
      avgResolutionHours: null,
      fastestResolutionHours: null,
      slowestResolutionHours: null,
      resolvedWithinExpectedTime: 0,
      resolvedAfterExpectedTime: 0
    };

    const openReports =
      t.totalReports - t.resolvedReports - t.rejectedReports;

    const resolutionRate =
      t.totalReports > 0 ? Math.round((t.resolvedReports / t.totalReports) * 100) : 0;

    const statusCountMap = new Map((agg.byStatus || []).map((s) => [s._id, s.count]));
    const byStatus = Object.values(ReportStatus).map((status) => ({
      status,
      label: status.replace(/_/g, ' '),
      count: statusCountMap.get(status) || 0
    }));

    const catCountMap = new Map((agg.byCategory || []).map((c) => [c._id, c.count]));
    const byCategory = Object.values(IssueCategories).map((category) => ({
      category,
      label: CATEGORY_LABELS[category] || category.replace(/_/g, ' '),
      count: catCountMap.get(category) || 0
    }));

    const prioCountMap = new Map((agg.byPriority || []).map((p) => [p._id, p.count]));
    const byPriority = Object.values(ReportPriority).map((priority) => ({
      priority,
      label: priority,
      count: prioCountMap.get(priority) || 0
    }));

    const byDepartment = (agg.byDepartment || []).map((d) => {
      const slaDenom = (d.resolvedWithinSla || 0) + (d.resolvedAfterSla || 0);
      return {
        departmentId: d._id ? d._id.toString() : null,
        name: d.name,
        code: d.code,
        total: d.total,
        open: d.open,
        resolved: d.resolved,
        avgResolutionHours: roundOneDecimal(d.avgResolutionHours),
        resolvedWithinSla: d.resolvedWithinSla || 0,
        resolvedAfterSla: d.resolvedAfterSla || 0,
        slaComplianceRate: slaDenom > 0 ? Math.round((d.resolvedWithinSla / slaDenom) * 100) : null
      };
    });

    const monthlyTrends = buildMonthlyTrends(agg.monthlySubmitted, agg.monthlyResolved, filters);

    return {
      kpis: {
        totalReports: t.totalReports,
        pendingReports: t.pendingReports,
        verifiedReports: t.verifiedReports,
        inProgressReports: t.inProgressReports,
        resolvedReports: t.resolvedReports,
        rejectedReports: t.rejectedReports,
        openReports,
        resolutionRate,
        avgResolutionHours: roundOneDecimal(resStats.avgResolutionHours),
        fastestResolutionHours: roundOneDecimal(resStats.fastestResolutionHours),
        slowestResolutionHours: roundOneDecimal(resStats.slowestResolutionHours)
      },
      distributions: {
        byStatus,
        byCategory,
        byPriority,
        byDepartment,
        openVsResolved: {
          open: openReports,
          resolved: t.resolvedReports,
          rejected: t.rejectedReports
        }
      },
      monthlyTrends,
      resolutionPerformance: {
        totalResolved: resStats.totalResolved,
        avgResolutionHours: roundOneDecimal(resStats.avgResolutionHours),
        fastestResolutionHours: roundOneDecimal(resStats.fastestResolutionHours),
        slowestResolutionHours: roundOneDecimal(resStats.slowestResolutionHours),
        resolvedWithinExpectedTime: resStats.resolvedWithinExpectedTime || 0,
        resolvedAfterExpectedTime: resStats.resolvedAfterExpectedTime || 0,
        byDepartment
      },
      slaAnalytics,
      meta: {
        appliedFilters: {
          startDate: filters.startDate || null,
          endDate: filters.endDate || null,
          category: filters.category || null,
          status: filters.status || null,
          priority: filters.priority || null,
          department: filters.department || null
        },
        generatedAt: new Date().toISOString(),
        isEmpty: t.totalReports === 0
      }
    };
  }

  /**
   * Generate filtered operational CSV export with RFC-4180 escaping & formula-injection protection.
   * Strictly excludes citizen emails, private citizen PII, and internal notes.
   */
  async generateCsvExport(filters = {}) {
    const matchQuery = this.repo.buildMatchQuery(filters);
    const [config, reports] = await Promise.all([
      this.slaService.getConfig(),
      this.repo.findReportsForExport(matchQuery, filters.limit)
    ]);

    const now = new Date();
    const headers = [
      'Complaint ID',
      'Title',
      'Category',
      'Status',
      'Priority',
      'Assigned Department',
      'Created At',
      'Resolved At',
      'Resolution Duration (Hours)',
      'SLA Status'
    ];

    const rows = reports.map((r) => {
      const isResolved = r.status === ReportStatus.RESOLVED;
      const resolvedDate = isResolved ? r.sla?.resolvedAt || r.updatedAt : null;
      const durationHours =
        isResolved && resolvedDate && r.createdAt
          ? roundOneDecimal(
              Math.max(0, (new Date(resolvedDate).getTime() - new Date(r.createdAt).getTime()) / 3600000)
            )
          : '';
      const slaStatus =
        r.sla && r.sla.deadlineAt ? evaluateSlaStatus(r, config, now) : 'UNAVAILABLE';

      return [
        r._id.toString(),
        r.title,
        r.category,
        r.status,
        r.priority || ReportPriority.MEDIUM,
        r.assignedDepartment?.name || 'Unassigned',
        r.createdAt ? new Date(r.createdAt).toISOString() : '',
        resolvedDate ? new Date(resolvedDate).toISOString() : '',
        durationHours === null ? '' : durationHours,
        slaStatus
      ]
        .map(sanitizeCsvCell)
        .join(',');
    });

    const csvContent = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n');
    const dateStamp = new Date().toISOString().slice(0, 10);
    return {
      csvContent,
      filename: `fixmystreet-complaints-${dateStamp}.csv`,
      count: reports.length
    };
  }

  /**
   * Generate formatted academic-grade PDF summary report using PDFKit.
   */
  async generatePdfExport(filters = {}) {
    const analytics = await this.getAdvancedAnalytics(filters);

    const pdfBuffer = await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 45 });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const ensureSpace = (needed = 90) => {
        if (doc.y + needed > 760) {
          doc.addPage();
        }
      };

      const sectionTitle = (title) => {
        ensureSpace(70);
        doc.moveDown(0.7);
        doc.fontSize(13).fillColor('#0f172a').text(title);
        doc.moveTo(45, doc.y + 2).lineTo(550, doc.y + 2).strokeColor('#cbd5e1').stroke();
        doc.moveDown(0.5);
      };

      // Title Header
      doc.fontSize(18).fillColor('#065f46').text('FixMyStreet — Municipal Analytics & Reporting Summary');
      doc.moveDown(0.3);
      doc.fontSize(9).fillColor('#475569').text(`Generated At: ${new Date(analytics.meta.generatedAt).toUTCString()}`);

      const filterParts = Object.entries(analytics.meta.appliedFilters)
        .filter(([, val]) => Boolean(val))
        .map(([k, val]) => `${k}: ${val}`);
      doc.text(`Applied Filters: ${filterParts.length > 0 ? filterParts.join(' | ') : 'None (All Records)'}`);

      // 1. KPI Summary
      sectionTitle('1. Key Performance Indicators');
      const { kpis } = analytics;
      doc.fontSize(10).fillColor('#1e293b');
      doc.text(
        `Total Complaints: ${kpis.totalReports}    |    Pending Review: ${kpis.pendingReports}    |    Verified: ${kpis.verifiedReports}    |    In Progress: ${kpis.inProgressReports}`
      );
      doc.text(
        `Resolved: ${kpis.resolvedReports}    |    Rejected: ${kpis.rejectedReports}    |    Resolution Rate: ${kpis.resolutionRate}%`
      );
      doc.text(
        `Average Resolution Time: ${
          kpis.avgResolutionHours !== null ? `${kpis.avgResolutionHours} hrs` : 'N/A (no resolved reports)'
        }`
      );

      // 2. Status Distribution
      sectionTitle('2. Complaint Status Distribution');
      doc.fontSize(9.5).fillColor('#334155');
      analytics.distributions.byStatus.forEach((s) => {
        doc.text(`• ${s.label}: ${s.count}`);
      });

      // 3. Category & Priority Summaries
      sectionTitle('3. Category & Priority Breakdown');
      doc.fontSize(9.5).fillColor('#0f172a').text('By Category:', { continued: false });
      doc.fillColor('#334155');
      analytics.distributions.byCategory.forEach((c) => {
        doc.text(`  - ${c.label}: ${c.count}`);
      });
      doc.moveDown(0.3);
      doc.fillColor('#0f172a').text('By Priority:', { continued: false });
      doc.fillColor('#334155');
      analytics.distributions.byPriority.forEach((p) => {
        doc.text(`  - ${p.label}: ${p.count}`);
      });

      // 4. Department & Resolution Performance
      sectionTitle('4. Resolution & Department Performance');
      const rp = analytics.resolutionPerformance;
      doc.fontSize(9.5).fillColor('#334155');
      doc.text(
        `Resolved Total: ${rp.totalResolved} | Fastest: ${
          rp.fastestResolutionHours !== null ? `${rp.fastestResolutionHours} hrs` : 'N/A'
        } | Slowest: ${
          rp.slowestResolutionHours !== null ? `${rp.slowestResolutionHours} hrs` : 'N/A'
        }`
      );
      doc.text(
        `Within Expected SLA Time: ${rp.resolvedWithinExpectedTime} | After Expected SLA Time: ${rp.resolvedAfterExpectedTime}`
      );
      doc.moveDown(0.3);
      if (analytics.distributions.byDepartment.length === 0) {
        doc.text('No department statistics available for the selected filters.');
      } else {
        analytics.distributions.byDepartment.forEach((d) => {
          ensureSpace(24);
          const avgTxt = d.avgResolutionHours !== null ? `${d.avgResolutionHours}h avg` : 'N/A';
          const slaTxt = d.slaComplianceRate !== null ? `${d.slaComplianceRate}% SLA` : 'SLA N/A';
          doc.text(`• ${d.name} (${d.code}): Total ${d.total}, Open ${d.open}, Resolved ${d.resolved}, ${avgTxt}, ${slaTxt}`);
        });
      }

      // 5. Monthly Trends
      sectionTitle('5. Monthly Complaint Trends (Submitted vs Resolved)');
      doc.fontSize(9.5).fillColor('#334155');
      if (analytics.monthlyTrends.length === 0) {
        doc.text('No monthly trend data available for the selected filters.');
      } else {
        analytics.monthlyTrends.forEach((m) => {
          ensureSpace(20);
          doc.text(`• ${m.label} (${m.month}): Submitted ${m.submitted}, Resolved ${m.resolved}`);
        });
      }

      // 6. SLA Performance
      sectionTitle('6. SLA Compliance Analytics');
      const sla = analytics.slaAnalytics;
      doc.fontSize(9.5).fillColor('#334155');
      doc.text(
        `Applicable SLAs: ${sla.applicableSlaCount} (Unavailable/Unassigned SLA: ${sla.unavailableSlaCount})`
      );
      doc.text(
        `On Track: ${sla.onTrackCount} | At Risk: ${sla.atRiskCount} | Breached: ${sla.breachedCount} | Compliance Rate: ${
          sla.complianceRate !== null ? `${sla.complianceRate}%` : 'Unavailable (no SLA-evaluated resolutions)'
        }`
      );
      doc.text(
        `Resolved Within SLA: ${sla.resolvedWithinSlaCount} | Resolved Outside SLA: ${sla.resolvedOutsideSlaCount}`
      );

      doc.end();
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    return {
      pdfBuffer,
      filename: `fixmystreet-analytics-${dateStamp}.pdf`
    };
  }
}

module.exports = new AnalyticsService();
module.exports.AnalyticsService = AnalyticsService;
module.exports.sanitizeCsvCell = sanitizeCsvCell;
