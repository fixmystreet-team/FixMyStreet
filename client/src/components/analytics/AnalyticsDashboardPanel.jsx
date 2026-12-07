import React, { useState, useEffect, useCallback } from 'react';
import { analyticsApi } from '../../services/api';
import {
  StatusDonutChart,
  HorizontalBarChart,
  OpenVsResolvedChart,
  MonthlyTrendChart
} from './AnalyticsCharts';
import {
  BarChart3,
  Download,
  FileText,
  RotateCcw,
  Loader2,
  AlertCircle,
  RefreshCw,
  Clock,
  ShieldCheck
} from 'lucide-react';

const INITIAL_FILTERS = {
  startDate: '',
  endDate: '',
  category: '',
  status: '',
  priority: '',
  department: ''
};

function triggerBlobDownload(blobData, filename) {
  const blob = blobData instanceof Blob ? blobData : new Blob([blobData]);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function AnalyticsDashboardPanel({ departments = [] }) {
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportError, setExportError] = useState('');
  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const buildQueryParams = useCallback(() => {
    const params = {};
    if (filters.startDate) params.startDate = filters.startDate;
    if (filters.endDate) params.endDate = filters.endDate;
    if (filters.category) params.category = filters.category;
    if (filters.status) params.status = filters.status;
    if (filters.priority) params.priority = filters.priority;
    if (filters.department) params.department = filters.department;
    return params;
  }, [filters]);

  const loadAnalytics = useCallback(async () => {
    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
      setError('Start date must be before or equal to end date.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await analyticsApi.getOverview(buildQueryParams());
      setAnalytics(res.data.data.analytics);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load advanced analytics.');
    } finally {
      setLoading(false);
    }
  }, [filters.startDate, filters.endDate, buildQueryParams]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleFilterChange = (field, value) => {
    setFilters((prev) => ({ ...prev, [field]: value }));
  };

  const handleResetFilters = () => {
    setFilters(INITIAL_FILTERS);
    setError('');
    setExportError('');
  };

  const handleExportCsv = async () => {
    if (exportingCsv || exportingPdf) return;
    setExportingCsv(true);
    setExportError('');
    try {
      const res = await analyticsApi.exportCsv(buildQueryParams());
      const stamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(res.data, `fixmystreet-complaints-${stamp}.csv`);
    } catch (err) {
      setExportError(err.response?.data?.message || 'Failed to export CSV report.');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleExportPdf = async () => {
    if (exportingCsv || exportingPdf) return;
    setExportingPdf(true);
    setExportError('');
    try {
      const res = await analyticsApi.exportPdf(buildQueryParams());
      const stamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(res.data, `fixmystreet-analytics-${stamp}.pdf`);
    } catch (err) {
      setExportError(err.response?.data?.message || 'Failed to export PDF summary.');
    } finally {
      setExportingPdf(false);
    }
  };

  const hasActiveFilters = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-6">
      {/* Header + Export Controls + Filter Bar */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center space-x-2.5">
            <BarChart3 className="w-5 h-5 text-emerald-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Advanced Analytics &amp; Reporting</h2>
              <p className="text-xs text-slate-500">
                Real-time MongoDB aggregations covering operational throughput, monthly trends, and SLA compliance.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingCsv || exportingPdf}
              onClick={handleExportCsv}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition disabled:opacity-50"
            >
              {exportingCsv ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{exportingCsv ? 'Exporting CSV...' : 'Export CSV'}</span>
            </button>

            <button
              type="button"
              disabled={exportingCsv || exportingPdf}
              onClick={handleExportPdf}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition disabled:opacity-50"
            >
              {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span>{exportingPdf ? 'Generating PDF...' : 'Export PDF'}</span>
            </button>
          </div>
        </div>

        {exportError && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{exportError}</span>
          </div>
        )}

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label htmlFor="analytics-start-date" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Start Date
            </label>
            <input
              id="analytics-start-date"
              type="date"
              value={filters.startDate}
              onChange={(e) => handleFilterChange('startDate', e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
            />
          </div>

          <div>
            <label htmlFor="analytics-end-date" className="block text-[11px] font-semibold text-slate-600 mb-1">
              End Date
            </label>
            <input
              id="analytics-end-date"
              type="date"
              value={filters.endDate}
              onChange={(e) => handleFilterChange('endDate', e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
            />
          </div>

          <div>
            <label htmlFor="analytics-category" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Category
            </label>
            <select
              id="analytics-category"
              value={filters.category}
              onChange={(e) => handleFilterChange('category', e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="">All Categories</option>
              <option value="POTHOLE">Pothole</option>
              <option value="GARBAGE">Garbage</option>
              <option value="STREETLIGHT">Streetlight</option>
              <option value="WATER_LEAKAGE">Water Leakage</option>
              <option value="INFRASTRUCTURE_OTHER">Infrastructure Other</option>
            </select>
          </div>

          <div>
            <label htmlFor="analytics-status" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Status
            </label>
            <select
              id="analytics-status"
              value={filters.status}
              onChange={(e) => handleFilterChange('status', e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="">All Statuses</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="UNDER_REVIEW">Under Review</option>
              <option value="VERIFIED">Verified</option>
              <option value="ASSIGNED">Assigned</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="RESOLVED">Resolved</option>
              <option value="REJECTED">Rejected</option>
            </select>
          </div>

          <div>
            <label htmlFor="analytics-priority" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Priority
            </label>
            <select
              id="analytics-priority"
              value={filters.priority}
              onChange={(e) => handleFilterChange('priority', e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="">All Priorities</option>
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="CRITICAL">Critical</option>
            </select>
          </div>

          <div>
            <label htmlFor="analytics-department" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Department
            </label>
            <select
              id="analytics-department"
              value={filters.department}
              onChange={(e) => handleFilterChange('department', e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center space-x-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          </div>
        )}
      </section>

      {/* Loading / Error / Content */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-16 text-center text-slate-500 text-sm flex items-center justify-center space-x-2">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
          <span>Loading advanced analytics...</span>
        </div>
      ) : error ? (
        <div className="bg-rose-50 rounded-xl border border-rose-200 p-6 flex items-center justify-between gap-3 text-rose-700 text-xs">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadAnalytics}
            className="inline-flex items-center space-x-1 px-3 py-1.5 bg-white border border-rose-200 rounded-lg font-semibold hover:bg-rose-100"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : !analytics || analytics.meta?.isEmpty ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-700">No complaints match the selected filters.</p>
          <p className="text-xs text-slate-500">
            Adjust or reset filters to inspect municipal analytics across historical complaints.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-2 inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <section aria-label="Analytics KPI Cards" className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 uppercase">Total Complaints</span>
              <div className="mt-1.5 text-2xl font-bold text-slate-900">{analytics.kpis.totalReports}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-amber-600 uppercase">Pending Review</span>
              <div className="mt-1.5 text-2xl font-bold text-amber-700">{analytics.kpis.pendingReports}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-sky-600 uppercase">Verified</span>
              <div className="mt-1.5 text-2xl font-bold text-sky-700">{analytics.kpis.verifiedReports}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-purple-600 uppercase">In Progress</span>
              <div className="mt-1.5 text-2xl font-bold text-purple-700">{analytics.kpis.inProgressReports}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-emerald-600 uppercase">Resolved</span>
              <div className="mt-1.5 text-2xl font-bold text-emerald-700">{analytics.kpis.resolvedReports}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-rose-600 uppercase">Rejected</span>
              <div className="mt-1.5 text-2xl font-bold text-rose-700">{analytics.kpis.rejectedReports}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 uppercase">Avg Resolution Time</span>
              <div className="mt-1.5 text-2xl font-bold text-slate-900">
                {analytics.kpis.avgResolutionHours !== null ? `${analytics.kpis.avgResolutionHours}h` : 'N/A'}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[11px] font-semibold text-emerald-600 uppercase">Resolution Rate</span>
              <div className="mt-1.5 text-2xl font-bold text-emerald-700">{analytics.kpis.resolutionRate}%</div>
            </div>
          </section>

          {/* Distributions Row 1: Status Donut + Open vs Resolved */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-4">Complaint Status Distribution</h3>
              <StatusDonutChart data={analytics.distributions.byStatus} />
            </section>

            <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-4">Open vs Resolved Complaints</h3>
              <OpenVsResolvedChart
                open={analytics.distributions.openVsResolved.open}
                resolved={analytics.distributions.openVsResolved.resolved}
                rejected={analytics.distributions.openVsResolved.rejected}
              />
            </section>
          </div>

          {/* Distributions Row 2: Category & Priority */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-4">Complaints by Category</h3>
              <HorizontalBarChart
                items={analytics.distributions.byCategory}
                barColor="bg-emerald-500"
              />
            </section>

            <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-4">Complaints by Priority</h3>
              <HorizontalBarChart
                items={analytics.distributions.byPriority}
                barColor="bg-indigo-500"
              />
            </section>
          </div>

          {/* Monthly Trends */}
          <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-4">
              Monthly Complaint Trends (Submitted vs Resolved)
            </h3>
            <MonthlyTrendChart trends={analytics.monthlyTrends} />
          </section>

          {/* Department & Resolution Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-4">Complaints by Department</h3>
              <HorizontalBarChart
                items={analytics.distributions.byDepartment}
                labelKey="name"
                valueKey="total"
                barColor="bg-sky-500"
              />
            </section>

            <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
              <div className="flex items-center space-x-2">
                <Clock className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">Resolution Performance</h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Average</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {analytics.resolutionPerformance.avgResolutionHours !== null
                      ? `${analytics.resolutionPerformance.avgResolutionHours}h`
                      : 'N/A'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Fastest</div>
                  <div className="mt-1 text-base font-bold text-emerald-700">
                    {analytics.resolutionPerformance.fastestResolutionHours !== null
                      ? `${analytics.resolutionPerformance.fastestResolutionHours}h`
                      : 'N/A'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Slowest</div>
                  <div className="mt-1 text-base font-bold text-amber-700">
                    {analytics.resolutionPerformance.slowestResolutionHours !== null
                      ? `${analytics.resolutionPerformance.slowestResolutionHours}h`
                      : 'N/A'}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                  <span className="text-emerald-800 font-medium">Resolved Within Expected Time</span>
                  <div className="mt-1 text-lg font-bold text-emerald-900">
                    {analytics.resolutionPerformance.resolvedWithinExpectedTime}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
                  <span className="text-rose-800 font-medium">Resolved After Expected Time</span>
                  <div className="mt-1 text-lg font-bold text-rose-900">
                    {analytics.resolutionPerformance.resolvedAfterExpectedTime}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* SLA Performance Analytics */}
          <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">SLA Performance Analytics</h3>
              </div>
              {analytics.slaAnalytics.unavailableSlaCount > 0 && (
                <span className="text-[11px] text-slate-500">
                  {analytics.slaAnalytics.unavailableSlaCount} complaint(s) have unavailable SLA deadlines and are excluded from SLA compliance rates.
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Applicable SLAs</div>
                <div className="mt-1 text-lg font-bold text-slate-900">
                  {analytics.slaAnalytics.applicableSlaCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                <div className="text-blue-700 font-medium">Compliance %</div>
                <div className="mt-1 text-lg font-bold text-blue-900">
                  {analytics.slaAnalytics.complianceRate !== null
                    ? `${analytics.slaAnalytics.complianceRate}%`
                    : 'N/A'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                <div className="text-emerald-700 font-medium">On Track</div>
                <div className="mt-1 text-lg font-bold text-emerald-900">
                  {analytics.slaAnalytics.onTrackCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                <div className="text-amber-700 font-medium">At Risk</div>
                <div className="mt-1 text-lg font-bold text-amber-900">
                  {analytics.slaAnalytics.atRiskCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
                <div className="text-rose-700 font-medium">Breached</div>
                <div className="mt-1 text-lg font-bold text-rose-900">
                  {analytics.slaAnalytics.breachedCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                <div className="text-emerald-700 font-medium">Within SLA</div>
                <div className="mt-1 text-lg font-bold text-emerald-900">
                  {analytics.slaAnalytics.resolvedWithinSlaCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
                <div className="text-rose-700 font-medium">Outside SLA</div>
                <div className="mt-1 text-lg font-bold text-rose-900">
                  {analytics.slaAnalytics.resolvedOutsideSlaCount}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
              <div className="overflow-x-auto">
                <h4 className="text-xs font-semibold text-slate-700 mb-2">SLA Performance by Priority</h4>
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="py-2 px-3">Priority</th>
                      <th className="py-2 px-3">Total</th>
                      <th className="py-2 px-3">Breached</th>
                      <th className="py-2 px-3">Compliance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.slaAnalytics.byPriority.map((row) => (
                      <tr key={row.priority}>
                        <td className="py-2 px-3 font-semibold text-slate-800">{row.priority}</td>
                        <td className="py-2 px-3">{row.total}</td>
                        <td className="py-2 px-3 text-rose-700">{row.breached}</td>
                        <td className="py-2 px-3 font-semibold">
                          {row.complianceRate !== null ? `${row.complianceRate}%` : 'N/A'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto">
                <h4 className="text-xs font-semibold text-slate-700 mb-2">SLA &amp; Resolution by Department</h4>
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="py-2 px-3">Department</th>
                      <th className="py-2 px-3">Total</th>
                      <th className="py-2 px-3">Resolved</th>
                      <th className="py-2 px-3">Avg Time</th>
                      <th className="py-2 px-3">SLA %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.distributions.byDepartment.map((dept) => (
                      <tr key={dept.name}>
                        <td className="py-2 px-3 font-semibold text-slate-800">{dept.name}</td>
                        <td className="py-2 px-3">{dept.total}</td>
                        <td className="py-2 px-3">{dept.resolved}</td>
                        <td className="py-2 px-3">
                          {dept.avgResolutionHours !== null ? `${dept.avgResolutionHours}h` : 'N/A'}
                        </td>
                        <td className="py-2 px-3 font-semibold">
                          {dept.slaComplianceRate !== null ? `${dept.slaComplianceRate}%` : 'N/A'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
