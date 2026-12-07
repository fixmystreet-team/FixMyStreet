import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../services/api';
import { reportsApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import UserAvatar from '../components/common/UserAvatar';
import ComplaintMap from '../components/map/ComplaintMap';
import SlaManagementPanel from '../components/sla/SlaManagementPanel';
import AnalyticsDashboardPanel from '../components/analytics/AnalyticsDashboardPanel';
import AdminEmployeeVerification from '../components/admin/AdminEmployeeVerification';
import { getSlaStatusMeta, getPriorityMeta, formatDeadlineRemaining } from '../utils/slaMeta';
import { getAllowedNextStatuses, STATUS_LABELS, canAssignDepartmentForStatus } from '../utils/reportWorkflow';
import {
  ShieldAlert,
  CheckCircle,
  Clock,
  Building,
  AlertTriangle,
  RefreshCw,
  Search,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Table as TableIcon,
  Map as MapIcon,
  BarChart3,
  UserCheck
} from 'lucide-react';

export default function AdminDashboard() {
  const { user } = useAuth();
  const [viewMode, setViewMode] = useState('TABLE'); // 'TABLE' | 'MAP' | 'SLA' | 'ANALYTICS' | 'EMPLOYEES'
  const [reports, setReports] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [slaStats, setSlaStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [slaStatusFilter, setSlaStatusFilter] = useState('');
  const [escalationFilter, setEscalationFilter] = useState('');
  const [selectedReport, setSelectedReport] = useState(null);

  // Map view state
  const [mapReports, setMapReports] = useState([]);
  const [mapMeta, setMapMeta] = useState({ totalWithCoordinates: 0, missingCoordinatesCount: 0 });
  const [mapLoading, setMapLoading] = useState(false);
  const [mapError, setMapError] = useState('');
  const [mapFilters, setMapFilters] = useState({
    search: '',
    category: '',
    status: '',
    startDate: '',
    endDate: ''
  });

  // Modal / action state
  const [actionType, setActionType] = useState(''); // 'STATUS' or 'ASSIGN'
  const [newStatus, setNewStatus] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [deptEmployees, setDeptEmployees] = useState([]);
  const [loadingDeptEmployees, setLoadingDeptEmployees] = useState(false);
  const [workerName, setWorkerName] = useState('');
  const [actionError, setActionError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const hasSlaApi = Object.keys(api).includes('slaApi') && Boolean(api.slaApi);
      const useLiveSlaList = Boolean(slaStatusFilter && hasSlaApi && api.slaApi.listReports);
      const reportParams = {};
      if (statusFilter && !useLiveSlaList) reportParams.status = statusFilter;
      if (priorityFilter) reportParams.priority = priorityFilter;
      if (slaStatusFilter) reportParams.slaStatus = slaStatusFilter;
      if (escalationFilter !== '') reportParams.escalationLevel = escalationFilter;

      const [reportsRes, deptsRes, analyticsRes, slaStatsRes] = await Promise.all([
        useLiveSlaList ? api.slaApi.listReports(reportParams) : api.reportsApi.list(reportParams),
        api.departmentsApi.list(),
        api.analyticsApi.getSummary(),
        hasSlaApi && api.slaApi.getStats ? api.slaApi.getStats().catch(() => null) : Promise.resolve(null)
      ]);
      const fetchedReports = reportsRes.data.data.reports || [];
      setReports(
        useLiveSlaList && statusFilter
          ? fetchedReports.filter((r) => r.status === statusFilter)
          : fetchedReports
      );
      setDepartments(deptsRes.data.data.departments);
      setSummary(analyticsRes.data.data.summary);
      if (slaStatsRes?.data?.data?.stats) {
        setSlaStats(slaStatsRes.data.data.stats);
      }
    } catch (err) {
      console.error('Failed to load admin data', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [statusFilter, priorityFilter, slaStatusFilter, escalationFilter]);

  const fetchMapReports = useCallback(async () => {
    setMapLoading(true);
    setMapError('');
    try {
      const params = {};
      if (mapFilters.search.trim()) params.search = mapFilters.search.trim();
      if (mapFilters.category) params.category = mapFilters.category;
      if (mapFilters.status) params.status = mapFilters.status;
      if (mapFilters.startDate) params.startDate = mapFilters.startDate;
      if (mapFilters.endDate) params.endDate = mapFilters.endDate;

      const res = await reportsApi.listMap(params);
      setMapReports(res.data.data.reports || []);
      setMapMeta(res.data.data.meta || { totalWithCoordinates: 0, missingCoordinatesCount: 0 });
    } catch (err) {
      setMapError(err.response?.data?.message || 'Failed to load complaint map data');
    } finally {
      setMapLoading(false);
    }
  }, [mapFilters]);

  useEffect(() => {
    if (viewMode === 'MAP') {
      fetchMapReports();
    }
  }, [viewMode, fetchMapReports]);

  const handleMapFilterChange = (field, value) => {
    setMapFilters((prev) => ({ ...prev, [field]: value }));
  };

  const handleResetMapFilters = () => {
    setMapFilters({ search: '', category: '', status: '', startDate: '', endDate: '' });
  };

  const openStatusModal = (report) => {
    setSelectedReport(report);
    setActionType('STATUS');
    setNewStatus('');
    setRejectionReason('');
    setResolutionNotes('');
    setActionError('');
  };

  const loadDepartmentEmployees = async (deptId) => {
    const hasEmployeesApi =
      Object.keys(api).includes('departmentsApi') &&
      typeof api.departmentsApi?.listEmployees === 'function';
    if (!deptId || !hasEmployeesApi) {
      setDeptEmployees([]);
      return;
    }
    setLoadingDeptEmployees(true);
    try {
      const res = await api.departmentsApi.listEmployees(deptId);
      setDeptEmployees(res.data.data.employees || []);
    } catch {
      setDeptEmployees([]);
    } finally {
      setLoadingDeptEmployees(false);
    }
  };

  const openAssignModal = (report) => {
    const initialDeptId = report.assignedDepartment?._id || departments[0]?._id || '';
    const initialEmpId = report.assignedEmployee?._id || report.assignedEmployee || '';
    setSelectedReport(report);
    setActionType('ASSIGN');
    setSelectedDeptId(initialDeptId);
    setSelectedEmployeeId(initialEmpId);
    setWorkerName(report.assignedWorker || '');
    setActionError('');
    if (initialDeptId) {
      loadDepartmentEmployees(initialDeptId);
    }
  };

  const closeModal = () => {
    setSelectedReport(null);
    setActionType('');
    setSelectedEmployeeId('');
    setDeptEmployees([]);
  };

  const handleStatusSubmit = async (e) => {
    e.preventDefault();
    setActionError('');
    setSubmitting(true);
    try {
      await reportsApi.updateStatus(selectedReport._id, {
        status: newStatus,
        ...(newStatus === 'REJECTED' ? { rejectionReason } : {}),
        ...(newStatus === 'RESOLVED' ? { resolutionNotes } : {})
      });
      closeModal();
      await loadData();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Status transition failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDeptId) {
      setActionError('Please select a municipal department.');
      return;
    }
    setActionError('');
    setSubmitting(true);
    try {
      const payload = { departmentId: selectedDeptId };
      if (selectedEmployeeId) {
        payload.assignedEmployeeId = selectedEmployeeId;
      }
      if (workerName.trim()) {
        payload.assignedWorker = workerName.trim();
      }
      await reportsApi.assignDepartment(selectedReport._id, payload);
      closeModal();
      await loadData();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Department assignment failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-6 border-b border-slate-200 gap-4">
        <div className="flex items-center space-x-3.5">
          <Link to="/profile" title="Manage Profile" className="flex-shrink-0">
            <UserAvatar user={user} size="lg" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Municipal Administration Console</h1>
            <p className="mt-1 text-sm text-slate-600">
              Triage submitted reports, verify authentic defects, assign departments, and track resolutions.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('TABLE')}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                viewMode === 'TABLE'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Management Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('MAP')}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                viewMode === 'MAP'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Hotspot Map</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('SLA')}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                viewMode === 'SLA'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>SLA &amp; Escalations</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ANALYTICS')}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                viewMode === 'ANALYTICS'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Analytics &amp; Reports</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('EMPLOYEES')}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                viewMode === 'EMPLOYEES'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Employee Verification</span>
            </button>
          </div>

          <button
            onClick={viewMode === 'MAP' ? fetchMapReports : loadData}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium transition"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh Data</span>
          </button>
        </div>
      </div>

      {/* Analytics Summary Cards */}
      {summary && (
        <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Reports</span>
            <div className="mt-2 text-2xl font-bold text-slate-900">{summary.totalReports}</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <span className="text-xs font-semibold text-amber-600 uppercase tracking-wider">Pending Review</span>
            <div className="mt-2 text-2xl font-bold text-amber-600">{summary.pendingReviewReports}</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <span className="text-xs font-semibold text-purple-600 uppercase tracking-wider">In Progress</span>
            <div className="mt-2 text-2xl font-bold text-purple-600">{summary.inProgressReports}</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <span className="text-xs font-semibold text-emerald-600 uppercase tracking-wider">Resolution Rate</span>
            <div className="mt-2 text-2xl font-bold text-emerald-600">{summary.resolutionRate}%</div>
          </div>
        </div>
      )}

      {/* SLA Health Indicators */}
      {slaStats && (
        <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200">
            <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">SLA On Track</span>
            <div className="mt-1.5 text-xl font-bold text-emerald-900">{slaStats.onTrack ?? 0}</div>
          </div>
          <div className="bg-amber-50/70 p-4 rounded-xl border border-amber-200">
            <span className="text-xs font-semibold text-amber-700 uppercase tracking-wider">SLA At Risk</span>
            <div className="mt-1.5 text-xl font-bold text-amber-900">{slaStats.atRisk ?? 0}</div>
          </div>
          <div className="bg-rose-50/70 p-4 rounded-xl border border-rose-200">
            <span className="text-xs font-semibold text-rose-700 uppercase tracking-wider">SLA Breached</span>
            <div className="mt-1.5 text-xl font-bold text-rose-900">{slaStats.breached ?? 0}</div>
          </div>
          <div className="bg-blue-50/70 p-4 rounded-xl border border-blue-200">
            <span className="text-xs font-semibold text-blue-700 uppercase tracking-wider">SLA Compliance</span>
            <div className="mt-1.5 text-xl font-bold text-blue-900">{slaStats.complianceRate ?? 0}%</div>
          </div>
        </div>
      )}

      {viewMode === 'EMPLOYEES' ? (
        <div className="mt-8">
          <AdminEmployeeVerification departments={departments} onChanged={loadData} />
        </div>
      ) : viewMode === 'ANALYTICS' ? (
        <div className="mt-8">
          <AnalyticsDashboardPanel departments={departments} />
        </div>
      ) : viewMode === 'SLA' ? (
        <div className="mt-8">
          <SlaManagementPanel onSlaChanged={loadData} />
        </div>
      ) : viewMode === 'MAP' ? (
        <div className="mt-8">
          <ComplaintMap
            reports={mapReports}
            meta={mapMeta}
            loading={mapLoading}
            error={mapError}
            onRetry={fetchMapReports}
            isAdmin={true}
            filters={mapFilters}
            onFilterChange={handleMapFilterChange}
            onResetFilters={handleResetMapFilters}
          />
        </div>
      ) : (
        <>
          {/* Filter Toolbar */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center space-x-2">
            <label htmlFor="admin-status-filter" className="text-xs font-semibold text-slate-500">Status:</label>
            <select
              id="admin-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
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
          <div className="flex items-center space-x-2">
            <label htmlFor="admin-priority-filter" className="text-xs font-semibold text-slate-500">Priority:</label>
            <select
              id="admin-priority-filter"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">All Priorities</option>
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="CRITICAL">Critical</option>
            </select>
          </div>
          <div className="flex items-center space-x-2">
            <label htmlFor="admin-sla-filter" className="text-xs font-semibold text-slate-500">SLA:</label>
            <select
              id="admin-sla-filter"
              value={slaStatusFilter}
              onChange={(e) => setSlaStatusFilter(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">All SLA States</option>
              <option value="ON_TRACK">On Track</option>
              <option value="AT_RISK">At Risk</option>
              <option value="BREACHED">Breached</option>
              <option value="RESOLVED">SLA Resolved</option>
            </select>
          </div>
          <div className="flex items-center space-x-2">
            <label htmlFor="admin-escalation-filter" className="text-xs font-semibold text-slate-500">Escalation:</label>
            <select
              id="admin-escalation-filter"
              value={escalationFilter}
              onChange={(e) => setEscalationFilter(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">All Levels</option>
              <option value="0">Level 0 (None)</option>
              <option value="1">Level 1</option>
              <option value="2">Level 2</option>
              <option value="3">Level 3</option>
            </select>
          </div>
        </div>
        <span className="text-xs text-slate-500">{reports.length} reports listed</span>
      </div>

      {/* Reports Table */}
      <div className="mt-4 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-slate-600 text-xs font-semibold uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Report & Details</th>
                <th className="py-3 px-4">Category & Priority</th>
                <th className="py-3 px-4">Citizen</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">SLA & Deadline</th>
                <th className="py-3 px-4">Escalation</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="8" className="py-8 text-center text-slate-400">Loading reports...</td>
                </tr>
              ) : reports.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-8 text-center text-slate-400">No reports found matching criteria.</td>
                </tr>
              ) : (
                reports.map((report) => {
                  const slaMeta = getSlaStatusMeta(report.sla?.status, report.sla?.deadlineAt);
                  const priorityMeta = getPriorityMeta(report.priority);
                  const escalationLevel = report.sla?.escalationLevel || 0;
                  return (
                  <tr key={report._id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3.5 px-4 max-w-xs">
                      <Link to={`/reports/${report._id}`} className="font-bold text-slate-900 hover:text-emerald-600 line-clamp-1">
                        {report.title}
                      </Link>
                      <span className="text-xs text-slate-500 line-clamp-1">{report.location?.address}</span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col items-start gap-1">
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                          {report.category.replace('_', ' ')}
                        </span>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full border font-semibold ${priorityMeta.badgeClass}`}>
                          {priorityMeta.label}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">
                      <div>{report.citizen?.name || 'Citizen'}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border">
                        {report.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      {report.sla?.deadlineAt ? (
                        <div className="flex flex-col items-start gap-1">
                          <span className={`px-2 py-0.5 rounded-full border font-semibold ${slaMeta.badgeClass}`}>
                            {slaMeta.label}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatDeadlineRemaining(report.sla.deadlineAt, report.sla.status)}
                          </span>
                        </div>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-full border font-semibold ${slaMeta.badgeClass}`}>
                          {slaMeta.label}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      {escalationLevel > 0 ? (
                        <div className="flex flex-col items-start gap-0.5">
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                            Level {escalationLevel}
                          </span>
                          {report.sla?.escalationAcknowledgedAt && (
                            <span className="text-[11px] text-emerald-700 font-medium">Acknowledged</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">None</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 font-medium">
                      {report.assignedDepartment?.name ? (
                        <div className="flex flex-col">
                          <span className="text-indigo-700">{report.assignedDepartment.name}</span>
                          {report.assignedEmployee?.name && (
                            <span className="text-[11px] text-slate-500">Staff: {report.assignedEmployee.name}</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-2">
                      <button
                        onClick={() => openStatusModal(report)}
                        className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded transition"
                      >
                        Change Status
                      </button>
                      <button
                        onClick={() => openAssignModal(report)}
                        className="px-2.5 py-1 text-xs font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded transition"
                      >
                        Assign Dept
                      </button>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* Status Modal */}
      {actionType === 'STATUS' && selectedReport && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">Update Report Status</h3>
            <p className="text-xs text-slate-500 mt-1">
              Current Status: <span className="font-semibold text-slate-800">{selectedReport.status}</span>
            </p>

            {actionError && (
              <div className="mt-3 p-2.5 bg-red-50 text-red-700 text-xs rounded border border-red-200">
                {actionError}
              </div>
            )}

            <form onSubmit={handleStatusSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Select Next Status *</label>
                {getAllowedNextStatuses(selectedReport.status).length === 0 ? (
                  <p className="text-xs text-slate-500 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    This complaint is in a terminal state ({selectedReport.status}) and has no further status transitions.
                  </p>
                ) : (
                  <select
                    required
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">-- Choose Next Status --</option>
                    {getAllowedNextStatuses(selectedReport.status).map((statusKey) => (
                      <option key={statusKey} value={statusKey}>
                        {STATUS_LABELS[statusKey] || statusKey}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {newStatus === 'REJECTED' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Rejection Reason *</label>
                  <textarea
                    required
                    minLength={5}
                    rows={3}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                    placeholder="Provide specific rationale for rejection..."
                  />
                </div>
              )}

              {newStatus === 'RESOLVED' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Resolution Remarks</label>
                  <textarea
                    rows={2}
                    value={resolutionNotes}
                    onChange={(e) => setResolutionNotes(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                    placeholder="Details of remedial repair completed..."
                  />
                </div>
              )}

              <div className="pt-2 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !newStatus}
                  className="px-4 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-500 disabled:opacity-50"
                >
                  {submitting ? 'Updating...' : 'Confirm Transition'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Modal */}
      {actionType === 'ASSIGN' && selectedReport && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">Assign Municipal Department</h3>
            <p className="text-xs text-slate-500 mt-1">
              Report: <span className="font-semibold text-slate-800">{selectedReport.title}</span>
            </p>

            {!canAssignDepartmentForStatus(selectedReport.status) && (
              <div className="mt-3 p-2.5 bg-amber-50 text-amber-800 text-xs rounded border border-amber-200">
                Report is currently <strong>{selectedReport.status}</strong>. Reports must be <strong>VERIFIED</strong> before department assignment.
              </div>
            )}

            {actionError && (
              <div className="mt-3 p-2.5 bg-red-50 text-red-700 text-xs rounded border border-red-200">
                {actionError}
              </div>
            )}

            <form onSubmit={handleAssignSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Target Department *</label>
                {departments.length === 0 ? (
                  <p className="text-xs text-slate-500 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    No municipal departments available.
                  </p>
                ) : (
                  <select
                    required
                    value={selectedDeptId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedDeptId(nextId);
                      setSelectedEmployeeId('');
                      loadDepartmentEmployees(nextId);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">-- Select Department --</option>
                    {departments.map((d) => (
                      <option key={d._id} value={d._id}>
                        {d.name} ({d.code})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Assign Department Employee (Optional)
                </label>
                <select
                  aria-label="Assign Department Employee"
                  disabled={loadingDeptEmployees || !selectedDeptId}
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white disabled:opacity-60"
                >
                  <option value="">
                    {loadingDeptEmployees
                      ? 'Loading department staff...'
                      : deptEmployees.length === 0
                      ? '-- Notify all active department staff --'
                      : '-- Any staff in department (Optional) --'}
                  </option>
                  {deptEmployees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.name} {emp.designation ? `— ${emp.designation}` : ''} ({emp.employeeId})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Worker / Crew (Optional)</label>
                <input
                  type="text"
                  value={workerName}
                  onChange={(e) => setWorkerName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  placeholder="e.g. Field Crew Alpha / Technician Dave"
                />
              </div>

              <div className="pt-2 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !selectedDeptId}
                  className="px-4 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-500 disabled:opacity-50"
                >
                  {submitting ? 'Assigning...' : 'Confirm Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
