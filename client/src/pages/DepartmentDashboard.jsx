import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { reportsApi, slaApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import UserAvatar from '../components/common/UserAvatar';
import ComplaintMap from '../components/map/ComplaintMap';
import { getSlaStatusMeta, getPriorityMeta, formatDeadlineRemaining } from '../utils/slaMeta';
import {
  Building,
  LayoutGrid,
  Map as MapIcon,
  RefreshCw,
  Search,
  Clock,
  MapPin,
  AlertCircle,
  ChevronRight,
  UserCheck
} from 'lucide-react';

export default function DepartmentDashboard() {
  const { user } = useAuth();
  const [viewMode, setViewMode] = useState('LIST'); // 'LIST' | 'MAP'
  const [reports, setReports] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // List filters
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [slaStatusFilter, setSlaStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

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

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { limit: 50 };
      if (statusFilter) params.status = statusFilter;
      if (priorityFilter) params.priority = priorityFilter;
      if (slaStatusFilter) params.slaStatus = slaStatusFilter;
      if (searchQuery.trim()) params.search = searchQuery.trim();

      const [reportsRes, statsRes] = await Promise.all([
        reportsApi.list(params),
        slaApi.getDepartmentStats ? slaApi.getDepartmentStats().catch(() => null) : Promise.resolve(null)
      ]);
      setReports(reportsRes.data.data.reports || []);
      if (statsRes?.data?.data?.stats) {
        setStats(statsRes.data.data.stats);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load department complaints.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, slaStatusFilter, searchQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
      setMapError(err.response?.data?.message || 'Failed to load department map data.');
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Department & Employee Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-6 border-b border-slate-200 gap-4">
        <div className="flex items-center space-x-3.5">
          <Link to="/profile" title="Manage Profile" className="flex-shrink-0">
            <UserAvatar user={user} size="lg" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Department Workspace
              </h1>
              {user?.department?.name && (
                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  <Building className="w-3.5 h-3.5" />
                  <span>
                    {user.department.name} ({user.department.code})
                  </span>
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {user?.name}
              {user?.designation ? ` • ${user.designation}` : ''}
              {user?.employeeId ? ` • ID: ${user.employeeId}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('LIST')}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                viewMode === 'LIST'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>List View</span>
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
              <span>Map View</span>
            </button>
          </div>

          <button
            type="button"
            onClick={viewMode === 'MAP' ? fetchMapReports : loadData}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium transition"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Department KPI Strip */}
      {stats && (
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-indigo-50/70 p-4 rounded-xl border border-indigo-200">
            <span className="text-xs font-semibold text-indigo-700 uppercase tracking-wider">Assigned</span>
            <div className="mt-1.5 text-xl font-bold text-indigo-900">{stats.assignedCount ?? 0}</div>
          </div>
          <div className="bg-purple-50/70 p-4 rounded-xl border border-purple-200">
            <span className="text-xs font-semibold text-purple-700 uppercase tracking-wider">In Progress</span>
            <div className="mt-1.5 text-xl font-bold text-purple-900">{stats.inProgressCount ?? 0}</div>
          </div>
          <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200">
            <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">Resolved</span>
            <div className="mt-1.5 text-xl font-bold text-emerald-900">{stats.resolvedCount ?? 0}</div>
          </div>
          <div className="bg-amber-50/70 p-4 rounded-xl border border-amber-200">
            <span className="text-xs font-semibold text-amber-700 uppercase tracking-wider">SLA At Risk</span>
            <div className="mt-1.5 text-xl font-bold text-amber-900">{stats.atRiskCount ?? 0}</div>
          </div>
          <div className="bg-rose-50/70 p-4 rounded-xl border border-rose-200">
            <span className="text-xs font-semibold text-rose-700 uppercase tracking-wider">SLA Breached</span>
            <div className="mt-1.5 text-xl font-bold text-rose-900">{stats.breachedCount ?? 0}</div>
          </div>
        </div>
      )}

      {viewMode === 'MAP' ? (
        <div className="mt-6">
          <ComplaintMap
            reports={mapReports}
            meta={mapMeta}
            loading={mapLoading}
            error={mapError}
            onRetry={fetchMapReports}
            isAdmin={false}
            filters={mapFilters}
            onFilterChange={handleMapFilterChange}
            onResetFilters={handleResetMapFilters}
          />
        </div>
      ) : (
        <>
          {/* Filter Toolbar */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search report title or ID..."
                  className="pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>

              <select
                aria-label="Filter Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="">All Statuses</option>
                <option value="ASSIGNED">Assigned</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="RESOLVED">Resolved</option>
              </select>

              <select
                aria-label="Filter Priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="">All Priorities</option>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>

              <select
                aria-label="Filter SLA Status"
                value={slaStatusFilter}
                onChange={(e) => setSlaStatusFilter(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="">All SLA States</option>
                <option value="ON_TRACK">On Track</option>
                <option value="AT_RISK">At Risk</option>
                <option value="BREACHED">Breached</option>
                <option value="RESOLVED">SLA Resolved</option>
              </select>
            </div>

            <span className="text-xs text-slate-500">{reports.length} department complaints</span>
          </div>

          {error && (
            <div className="mt-6 p-4 bg-rose-50 text-rose-700 text-sm rounded-lg flex items-center space-x-2 border border-rose-200">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-16 text-center text-slate-500 text-sm">
              Loading department complaint queue...
            </div>
          ) : reports.length === 0 ? (
            <div className="mt-6 bg-white border border-dashed border-slate-300 rounded-xl p-12 text-center">
              <Building className="w-8 h-8 text-slate-400 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-slate-800">No complaints assigned yet</h3>
              <p className="mt-1 text-sm text-slate-500">
                Complaints assigned to your department will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {reports.map((report) => {
                const slaMeta = getSlaStatusMeta(report.sla?.status, report.sla?.deadlineAt);
                const priorityMeta = getPriorityMeta(report.priority);
                const assignedEmployeeId =
                  report.assignedEmployee?._id || report.assignedEmployee || null;
                const isAssignedToMe = Boolean(
                  assignedEmployeeId && user?._id && assignedEmployeeId === user._id
                );

                return (
                  <Link
                    key={report._id}
                    to={`/reports/${report._id}`}
                    className={`group bg-white rounded-xl border p-5 hover:border-emerald-400 hover:shadow-md transition flex flex-col justify-between ${
                      isAssignedToMe ? 'border-emerald-300 ring-1 ring-emerald-200' : 'border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 uppercase tracking-wide">
                          {report.category.replace('_', ' ')}
                        </span>
                        <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full border bg-indigo-50 text-indigo-700 border-indigo-200">
                          {report.status.replace('_', ' ')}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${priorityMeta.badgeClass}`}>
                          {priorityMeta.label}
                        </span>
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${slaMeta.badgeClass}`}>
                          {slaMeta.label}
                        </span>
                        {isAssignedToMe && (
                          <span className="inline-flex items-center space-x-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                            <UserCheck className="w-3 h-3" />
                            <span>Assigned to You</span>
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-bold text-slate-900 group-hover:text-emerald-700 transition line-clamp-1">
                        {report.title}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-500 line-clamp-2 leading-relaxed">
                        {report.description}
                      </p>

                      {report.assignedEmployee?.name && !isAssignedToMe && (
                        <p className="mt-2 text-[11px] text-indigo-700 font-medium">
                          Lead Staff: {report.assignedEmployee.name}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-500">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center space-x-1 truncate max-w-[70%]">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                          <span className="truncate">{report.location?.address}</span>
                        </span>
                        <span className="flex items-center text-emerald-600 font-semibold group-hover:translate-x-0.5 transition">
                          Work <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="flex items-center space-x-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>
                            {report.sla?.deadlineAt
                              ? formatDeadlineRemaining(report.sla.deadlineAt, report.sla.status)
                              : 'SLA Not Assigned'}
                          </span>
                        </span>
                        <span>Citizen: {report.citizen?.name || 'Citizen'}</span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
