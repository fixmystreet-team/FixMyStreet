import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import * as api from '../services/api';
import { reportsApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getSlaStatusMeta, getPriorityMeta, formatDeadlineRemaining } from '../utils/slaMeta';
import {
  getAllowedNextStatuses,
  getAllowedNextStatusesForRole,
  STATUS_LABELS,
  canAssignDepartmentForStatus
} from '../utils/reportWorkflow';
import ReportTimelineSection from '../components/reports/ReportTimelineSection';
import ReportDiscussionSection from '../components/reports/ReportDiscussionSection';
import ReportEvidenceSection from '../components/reports/ReportEvidenceSection';
import {
  ArrowLeft,
  MapPin,
  Calendar,
  Building,
  CheckCircle,
  AlertTriangle,
  ShieldCheck,
  User,
  ImageOff,
  Clock,
  Loader2,
  SlidersHorizontal
} from 'lucide-react';

const LIFECYCLE_STEPS = [
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'UNDER_REVIEW', label: 'Under Review' },
  { key: 'VERIFIED', label: 'Verified' },
  { key: 'ASSIGNED', label: 'Assigned' },
  { key: 'IN_PROGRESS', label: 'In Progress' },
  { key: 'RESOLVED', label: 'Resolved' }
];

export default function ReportDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const isEmployee = user?.role === 'DEPARTMENT_EMPLOYEE';
  const isStaff = isAdmin || isEmployee;

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [imageError, setImageError] = useState(false);

  // Timeline, discussion, and resolution evidence state
  const [timeline, setTimeline] = useState([]);
  const [timelineLoading, setTimelineLoading] = useState(true);
  const [timelineError, setTimelineError] = useState('');

  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState('');

  const [evidence, setEvidence] = useState([]);
  const [evidenceLoading, setEvidenceLoading] = useState(true);
  const [evidenceError, setEvidenceError] = useState('');

  // Admin inline status & department management state
  const [departments, setDepartments] = useState([]);
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [deptEmployees, setDeptEmployees] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [workerName, setWorkerName] = useState('');
  const [assignSubmitting, setAssignSubmitting] = useState(false);
  const [assignFeedback, setAssignFeedback] = useState({ type: '', text: '' });

  const [nextStatus, setNextStatus] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [statusSubmitting, setStatusSubmitting] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState({ type: '', text: '' });

  const refreshReport = useCallback(async () => {
    const res = await reportsApi.getById(id);
    setReport(res.data.data.report);
    return res.data.data.report;
  }, [id]);

  const loadTimeline = useCallback(async () => {
    if (!reportsApi.getTimeline) {
      setTimelineLoading(false);
      return;
    }
    setTimelineLoading(true);
    setTimelineError('');
    try {
      const res = await reportsApi.getTimeline(id);
      setTimeline(res.data.data.timeline || []);
    } catch (err) {
      setTimelineError(err.response?.data?.message || 'Failed to load activity timeline.');
    } finally {
      setTimelineLoading(false);
    }
  }, [id]);

  const loadComments = useCallback(async () => {
    if (!reportsApi.listComments) {
      setCommentsLoading(false);
      return;
    }
    setCommentsLoading(true);
    setCommentsError('');
    try {
      const res = await reportsApi.listComments(id);
      setComments(res.data.data.comments || []);
    } catch (err) {
      setCommentsError(err.response?.data?.message || 'Failed to load discussion comments.');
    } finally {
      setCommentsLoading(false);
    }
  }, [id]);

  const loadEvidence = useCallback(async () => {
    if (!reportsApi.listEvidence) {
      setEvidenceLoading(false);
      return;
    }
    setEvidenceLoading(true);
    setEvidenceError('');
    try {
      const res = await reportsApi.listEvidence(id);
      setEvidence(res.data.data.evidence || []);
    } catch (err) {
      setEvidenceError(err.response?.data?.message || 'Failed to load resolution evidence.');
    } finally {
      setEvidenceLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    reportsApi.getById(id)
      .then((res) => {
        if (!active) return;
        setReport(res.data.data.report);
        loadTimeline();
        loadComments();
        loadEvidence();
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.message || 'Failed to load report details');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, loadTimeline, loadComments, loadEvidence]);

  useEffect(() => {
    if (!isAdmin) return;
    const hasDeptsApi = Object.keys(api).includes('departmentsApi') && api.departmentsApi?.list;
    if (!hasDeptsApi) return;

    let active = true;
    api.departmentsApi
      .list()
      .then((res) => {
        if (!active) return;
        setDepartments(res.data.data.departments || []);
      })
      .catch(() => {
        if (active) setDepartments([]);
      });
    return () => {
      active = false;
    };
  }, [isAdmin]);

  useEffect(() => {
    if (!report) return;
    const currentDeptId = report.assignedDepartment?._id || report.assignedDepartment || '';
    const resolvedDeptId = currentDeptId || departments[0]?._id || '';
    setSelectedDeptId(resolvedDeptId);
    setSelectedEmployeeId(report.assignedEmployee?._id || report.assignedEmployee || '');
    setWorkerName(report.assignedWorker || '');
    setNextStatus('');
  }, [report, departments]);

  useEffect(() => {
    if (!isAdmin || !selectedDeptId) {
      setDeptEmployees([]);
      return;
    }
    const hasEmployeesApi =
      Object.keys(api).includes('departmentsApi') &&
      typeof api.departmentsApi?.listEmployees === 'function';
    if (!hasEmployeesApi) {
      setDeptEmployees([]);
      return;
    }

    let active = true;
    setLoadingEmployees(true);
    api.departmentsApi
      .listEmployees(selectedDeptId)
      .then((res) => {
        if (active) setDeptEmployees(res.data.data.employees || []);
      })
      .catch(() => {
        if (active) setDeptEmployees([]);
      })
      .finally(() => {
        if (active) setLoadingEmployees(false);
      });
    return () => {
      active = false;
    };
  }, [isAdmin, selectedDeptId]);

  const handleInlineStatusUpdate = async (e) => {
    e.preventDefault();
    if (statusSubmitting || !nextStatus) return;

    setStatusSubmitting(true);
    setStatusFeedback({ type: '', text: '' });
    try {
      const payload = { status: nextStatus };
      if (nextStatus === 'REJECTED') {
        payload.rejectionReason = rejectionReason.trim();
      }
      if (nextStatus === 'RESOLVED' && resolutionNotes.trim()) {
        payload.resolutionNotes = resolutionNotes.trim();
      }
      await reportsApi.updateStatus(id, payload);
      setNextStatus('');
      setRejectionReason('');
      setResolutionNotes('');
      await refreshReport();
      loadTimeline();
      setStatusFeedback({ type: 'success', text: 'Complaint status updated successfully.' });
    } catch (err) {
      setStatusFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Failed to update complaint status.'
      });
    } finally {
      setStatusSubmitting(false);
    }
  };

  const handleInlineAssignDepartment = async (e) => {
    e.preventDefault();
    if (assignSubmitting) return;
    if (!selectedDeptId) {
      setAssignFeedback({ type: 'error', text: 'Please select a municipal department.' });
      return;
    }

    setAssignSubmitting(true);
    setAssignFeedback({ type: '', text: '' });
    try {
      const payload = { departmentId: selectedDeptId };
      if (selectedEmployeeId) {
        payload.assignedEmployeeId = selectedEmployeeId;
      }
      if (workerName.trim()) {
        payload.assignedWorker = workerName.trim();
      }
      await reportsApi.assignDepartment(id, payload);
      await refreshReport();
      loadTimeline();
      setAssignFeedback({ type: 'success', text: 'Department assignment saved successfully.' });
    } catch (err) {
      setAssignFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Failed to assign department.'
      });
    } finally {
      setAssignSubmitting(false);
    }
  };

  const handleAddComment = async (payload) => {
    const res = await reportsApi.createComment(id, payload);
    const created = res.data.data.comment;
    setComments((prev) => [...prev, created]);
    loadTimeline();
  };

  const handleUpdateComment = async (commentId, payload) => {
    const res = await reportsApi.updateComment(id, commentId, payload);
    const updated = res.data.data.comment;
    setComments((prev) => prev.map((c) => (c._id === commentId ? updated : c)));
  };

  const handleDeleteComment = async (commentId) => {
    await reportsApi.deleteComment(id, commentId);
    setComments((prev) => prev.filter((c) => c._id !== commentId));
  };

  const handleUploadEvidence = async (formData) => {
    const res = await reportsApi.uploadEvidence(id, formData);
    const created = res.data.data.evidence;
    setEvidence((prev) => [created, ...prev]);
    loadTimeline();
  };

  const handleDeleteEvidence = async (evidenceId) => {
    await reportsApi.deleteEvidence(id, evidenceId);
    setEvidence((prev) => prev.filter((item) => item._id !== evidenceId));
    loadTimeline();
  };

  if (loading) {
    return <div className="py-20 text-center text-slate-500 text-sm">Loading report details...</div>;
  }

  if (error || !report) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-red-700">
          <p className="font-semibold">{error || 'Report not found'}</p>
          <Link to="/dashboard" className="mt-4 inline-block text-sm underline font-medium">
            Return to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const isRejected = report.status === 'REJECTED';
  const currentStepIndex = LIFECYCLE_STEPS.findIndex((s) => s.key === report.status);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <Link
        to={isAdmin ? '/admin' : isEmployee ? '/department' : '/dashboard'}
        className="inline-flex items-center space-x-1.5 text-sm text-slate-500 hover:text-slate-800 mb-6 font-medium"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Reports</span>
      </Link>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Header */}
        <div className="p-6 sm:p-8 border-b border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold px-2.5 py-1 rounded bg-slate-100 text-slate-700 uppercase tracking-wide">
                {report.category.replace('_', ' ')}
              </span>
              {report.priority && (
                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${getPriorityMeta(report.priority).badgeClass}`}>
                  Priority: {getPriorityMeta(report.priority).label}
                </span>
              )}
              {report.sla && (
                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${getSlaStatusMeta(report.sla.status, report.sla?.deadlineAt).badgeClass}`}>
                  SLA: {getSlaStatusMeta(report.sla.status, report.sla?.deadlineAt).label}
                </span>
              )}
              {(isAdmin || isEmployee) && (report.sla?.escalationLevel || 0) > 0 && (
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                  Escalation Level {report.sla.escalationLevel}
                </span>
              )}
            </div>
            <span
              className={`text-xs font-bold px-3 py-1 rounded-full border ${
                isRejected
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : report.status === 'RESOLVED'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-indigo-50 text-indigo-700 border-indigo-200'
              }`}
            >
              {report.status.replace('_', ' ')}
            </span>
          </div>

          {report.sla?.deadlineAt && (
            <div className="mb-4 inline-flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span>
                Target Resolution: <strong>{new Date(report.sla.deadlineAt).toLocaleString()}</strong> ({formatDeadlineRemaining(report.sla.deadlineAt, report.sla.status)})
              </span>
              {typeof report.sla.resolvedWithinSla === 'boolean' && (
                <span className={`ml-2 font-semibold ${report.sla.resolvedWithinSla ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {report.sla.resolvedWithinSla ? '• Met SLA' : '• Missed SLA'}
                </span>
              )}
            </div>
          )}

          <h1 className="text-2xl font-bold text-slate-900">{report.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <span className="flex items-center space-x-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>Reported on {new Date(report.createdAt).toLocaleDateString()}</span>
            </span>
            <span className="flex items-center space-x-1">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>{report.location?.address}</span>
            </span>
          </div>
        </div>

        {/* Progress Stepper */}
        <div className="p-6 sm:p-8 bg-slate-50/70 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-700 mb-4">Lifecycle Resolution Progress</h2>
          {isRejected ? (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-sm flex items-start space-x-3">
              <AlertTriangle className="w-5 h-5 flex-shrink-0 text-rose-500 mt-0.5" />
              <div>
                <span className="font-bold">Report Rejected by Municipal Authority</span>
                <p className="mt-1 text-xs text-rose-700">{report.rejectionReason || 'No specific reason provided.'}</p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              {LIFECYCLE_STEPS.map((step, idx) => {
                const isCompleted = idx <= currentStepIndex;
                const isCurrent = idx === currentStepIndex;
                return (
                  <div
                    key={step.key}
                    className={`p-3 rounded-lg border text-center transition ${
                      isCurrent
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-bold shadow-xs'
                        : isCompleted
                        ? 'bg-white border-slate-200 text-slate-700 font-medium'
                        : 'bg-slate-100/60 border-slate-200 text-slate-400'
                    }`}
                  >
                    <div className="text-xs mb-1">Step {idx + 1}</div>
                    <div className="text-xs">{step.label}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="p-6 sm:p-8 space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-slate-800 mb-2">Description</h3>
            <p className="text-sm text-slate-600 whitespace-pre-line leading-relaxed bg-slate-50 p-4 rounded-lg border border-slate-100">
              {report.description}
            </p>
          </div>

          {report.photoUrl && (
            <div>
              <h3 className="text-sm font-semibold text-slate-800 mb-2">Uploaded Photographic Evidence</h3>
              <div className="rounded-lg overflow-hidden border border-slate-200 max-w-md bg-slate-50">
                {imageError ? (
                  <div className="p-6 text-center text-slate-400 flex flex-col items-center justify-center">
                    <ImageOff className="w-8 h-8 mb-2 text-slate-400" />
                    <p className="text-xs text-slate-500 font-medium">Image could not be loaded</p>
                  </div>
                ) : (
                  <img
                    src={report.photoUrl}
                    alt="Report Evidence"
                    className="w-full h-auto object-cover max-h-64"
                    onError={() => setImageError(true)}
                  />
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100">
            <div>
              <h4 className="text-xs font-semibold uppercase text-slate-400 mb-1">Assigned Department</h4>
              <p className="text-sm font-medium text-slate-800 flex items-center space-x-1.5">
                <Building className="w-4 h-4 text-emerald-600" />
                <span>{report.assignedDepartment?.name || 'Pending assignment'}</span>
              </p>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase text-slate-400 mb-1">Dispatched Staff / Worker</h4>
              <p className="text-sm font-medium text-slate-800 flex items-center space-x-1.5">
                <User className="w-4 h-4 text-emerald-600" />
                <span>
                  {report.assignedEmployee?.name
                    ? `${report.assignedEmployee.name}${
                        report.assignedEmployee.designation ? ` (${report.assignedEmployee.designation})` : ''
                      }`
                    : report.assignedWorker || 'Unassigned'}
                </span>
              </p>
            </div>
          </div>

          {report.resolutionNotes && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg">
              <h4 className="text-xs font-bold uppercase text-emerald-800 mb-1 flex items-center space-x-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Resolution Remarks</span>
              </h4>
              <p className="text-sm text-emerald-900">{report.resolutionNotes}</p>
            </div>
          )}
        </div>
      </div>

      {/* Department Employee Field-Work Actions (Scoped strictly to IN_PROGRESS and RESOLVED) */}
      {isEmployee && (
        <section
          aria-labelledby="employee-actions-heading"
          className="mt-6 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
        >
          <div className="p-6 border-b border-slate-100 flex items-center space-x-2.5">
            <SlidersHorizontal className="w-5 h-5 text-emerald-600" />
            <div>
              <h2 id="employee-actions-heading" className="text-base font-bold text-slate-900">
                Department Field-Work Actions
              </h2>
              <p className="text-xs text-slate-500">
                Start repair work on assigned complaints and mark field repairs resolved with resolution remarks.
              </p>
            </div>
          </div>

          <form onSubmit={handleInlineStatusUpdate} className="p-6 space-y-4">
            {statusFeedback.text && (
              <div
                role="status"
                className={`p-2.5 rounded-lg text-xs border ${
                  statusFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {statusFeedback.text}
              </div>
            )}

            {getAllowedNextStatusesForRole(report.status, 'DEPARTMENT_EMPLOYEE').length === 0 ? (
              <p className="text-xs text-slate-500">
                No further employee field transitions are available from <strong>{report.status}</strong>.
              </p>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="employee-next-status"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Update Field Work Status
                  </label>
                  <select
                    id="employee-next-status"
                    required
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value)}
                    className="w-full max-w-md px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="">-- Select Next Work Status --</option>
                    {getAllowedNextStatusesForRole(report.status, 'DEPARTMENT_EMPLOYEE').map((statusKey) => (
                      <option key={statusKey} value={statusKey}>
                        {STATUS_LABELS[statusKey] || statusKey}
                      </option>
                    ))}
                  </select>
                </div>

                {nextStatus === 'RESOLVED' && (
                  <div>
                    <label
                      htmlFor="employee-resolution-notes"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Resolution Remarks (Optional)
                    </label>
                    <textarea
                      id="employee-resolution-notes"
                      rows={2}
                      value={resolutionNotes}
                      onChange={(e) => setResolutionNotes(e.target.value)}
                      placeholder="Describe the repair completed on-site..."
                      className="w-full max-w-lg px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={statusSubmitting || !nextStatus}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
                >
                  {statusSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{statusSubmitting ? 'Updating Status...' : 'Update Work Status'}</span>
                </button>
              </>
            )}
          </form>
        </section>
      )}

      {/* Admin Actions: Inline Status Management & Department Assignment */}
      {isAdmin && (
        <section
          aria-labelledby="admin-actions-heading"
          className="mt-6 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
        >
          <div className="p-6 border-b border-slate-100 flex items-center space-x-2.5">
            <SlidersHorizontal className="w-5 h-5 text-emerald-600" />
            <div>
              <h2 id="admin-actions-heading" className="text-base font-bold text-slate-900">
                Administrative Actions
              </h2>
              <p className="text-xs text-slate-500">
                Update complaint workflow status or assign a responsible municipal department directly.
              </p>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Inline Complaint Status Control */}
            <form
              onSubmit={handleInlineStatusUpdate}
              className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Complaint Status</h3>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {report.status.replace('_', ' ')}
                </span>
              </div>

              {statusFeedback.text && (
                <div
                  role="status"
                  className={`p-2.5 rounded-lg text-xs border ${
                    statusFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {statusFeedback.text}
                </div>
              )}

              {getAllowedNextStatuses(report.status).length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No further status transitions are available from <strong>{report.status}</strong>.
                </p>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="inline-next-status"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Select New Status
                    </label>
                    <select
                      id="inline-next-status"
                      required
                      value={nextStatus}
                      onChange={(e) => setNextStatus(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="">-- Select Next Status --</option>
                      {getAllowedNextStatuses(report.status).map((statusKey) => (
                        <option key={statusKey} value={statusKey}>
                          {STATUS_LABELS[statusKey] || statusKey}
                        </option>
                      ))}
                    </select>
                  </div>

                  {nextStatus === 'REJECTED' && (
                    <div>
                      <label
                        htmlFor="inline-rejection-reason"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Rejection Reason *
                      </label>
                      <textarea
                        id="inline-rejection-reason"
                        required
                        minLength={5}
                        rows={2}
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                        placeholder="Provide specific rationale for rejection..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                    </div>
                  )}

                  {nextStatus === 'RESOLVED' && (
                    <div>
                      <label
                        htmlFor="inline-resolution-notes"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Resolution Remarks (Optional)
                      </label>
                      <textarea
                        id="inline-resolution-notes"
                        rows={2}
                        value={resolutionNotes}
                        onChange={(e) => setResolutionNotes(e.target.value)}
                        placeholder="Details of remedial repair completed..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={statusSubmitting || !nextStatus}
                    className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
                  >
                    {statusSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{statusSubmitting ? 'Updating Status...' : 'Update Status'}</span>
                  </button>
                </>
              )}
            </form>

            {/* Inline Department Assignment Control */}
            <form
              onSubmit={handleInlineAssignDepartment}
              className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Assign Department</h3>
                <span className="text-xs font-medium text-indigo-700">
                  {report.assignedDepartment?.name || 'Unassigned'}
                </span>
              </div>

              {!canAssignDepartmentForStatus(report.status) && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                  Complaint status is <strong>{report.status.replace('_', ' ')}</strong>. Verify the complaint first to assign a department.
                </div>
              )}

              {assignFeedback.text && (
                <div
                  role="status"
                  className={`p-2.5 rounded-lg text-xs border ${
                    assignFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {assignFeedback.text}
                </div>
              )}

              <div>
                <label
                  htmlFor="inline-department-select"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Municipal Department
                </label>
                {departments.length === 0 ? (
                  <p className="text-xs text-slate-500 p-2 bg-white border border-slate-200 rounded-lg">
                    No municipal departments loaded.
                  </p>
                ) : (
                  <select
                    id="inline-department-select"
                    required
                    value={selectedDeptId}
                    onChange={(e) => {
                      setSelectedDeptId(e.target.value);
                      setSelectedEmployeeId('');
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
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
                <label
                  htmlFor="inline-employee-select"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Assign Department Employee (Optional)
                </label>
                <select
                  id="inline-employee-select"
                  disabled={loadingEmployees || !selectedDeptId}
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-60"
                >
                  <option value="">
                    {loadingEmployees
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
                <label
                  htmlFor="inline-worker-input"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Assigned Worker / Crew (Optional)
                </label>
                <input
                  id="inline-worker-input"
                  type="text"
                  value={workerName}
                  onChange={(e) => setWorkerName(e.target.value)}
                  placeholder="e.g. Field Crew Alpha"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={assignSubmitting || !selectedDeptId}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
              >
                {assignSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {assignSubmitting
                    ? 'Saving Assignment...'
                    : report.assignedDepartment
                    ? 'Update Department'
                    : 'Assign Department'}
                </span>
              </button>
            </form>
          </div>
        </section>
      )}

      {/* Discussion, Timeline, and Resolution Evidence Sections */}
      <div className="mt-6 space-y-6">
        <ReportTimelineSection
          timeline={timeline}
          loading={timelineLoading}
          error={timelineError}
          onRetry={loadTimeline}
          isAdmin={isStaff}
        />

        <ReportDiscussionSection
          comments={comments}
          loading={commentsLoading}
          error={commentsError}
          currentUser={user}
          onAddComment={handleAddComment}
          onUpdateComment={handleUpdateComment}
          onDeleteComment={handleDeleteComment}
        />

        <ReportEvidenceSection
          evidence={evidence}
          loading={evidenceLoading}
          error={evidenceError}
          isAdmin={isAdmin}
          canUpload={isStaff}
          onUploadEvidence={handleUploadEvidence}
          onDeleteEvidence={handleDeleteEvidence}
        />
      </div>
    </div>
  );
}
