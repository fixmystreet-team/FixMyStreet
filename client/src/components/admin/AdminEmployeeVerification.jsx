import React, { useState, useEffect, useCallback } from 'react';
import { adminEmployeeApi } from '../../services/api';
import EmployeeApplicationDetails from '../employees/EmployeeApplicationDetails';
import UserAvatar from '../common/UserAvatar';
import {
  UserCheck,
  Clock,
  XCircle,
  CheckCircle2,
  Eye,
  Search,
  RefreshCw,
  ShieldAlert,
  Ban,
  Check,
  X,
  AlertCircle
} from 'lucide-react';

export default function AdminEmployeeVerification({ departments = [], onChanged }) {
  const [activeTab, setActiveTab] = useState('PENDING'); // 'PENDING' | 'APPROVED' | 'REJECTED'
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [applications, setApplications] = useState([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Inspection / Review modal state
  const [selectedApplication, setSelectedApplication] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [adminRemarks, setAdminRemarks] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (departmentFilter) params.department = departmentFilter;
      if (searchQuery.trim()) params.search = searchQuery.trim();

      if (activeTab === 'APPROVED') {
        const [empRes, appCountsRes] = await Promise.all([
          adminEmployeeApi.listEmployees(params),
          adminEmployeeApi.listApplications({ status: 'PENDING', limit: 1 })
        ]);
        setEmployees(empRes.data.data.employees || []);
        if (appCountsRes.data.data?.counts) {
          setCounts(appCountsRes.data.data.counts);
        }
      } else {
        const res = await adminEmployeeApi.listApplications({
          ...params,
          status: activeTab
        });
        setApplications(res.data.data.applications || []);
        if (res.data.data.counts) {
          setCounts(res.data.data.counts);
        }
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load employee verification data.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, departmentFilter, searchQuery]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const openApplicationModal = async (appId) => {
    setLoadingDetails(true);
    setFeedback({ type: '', text: '' });
    setAdminRemarks('');
    setRejectionReason('');
    setShowRejectBox(false);
    try {
      const res = await adminEmployeeApi.getApplicationById(appId);
      setSelectedApplication(res.data.data.application);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load application details.');
    } finally {
      setLoadingDetails(false);
    }
  };

  const closeModal = () => {
    setSelectedApplication(null);
    setShowRejectBox(false);
    setRejectionReason('');
    setAdminRemarks('');
  };

  const handleApprove = async () => {
    if (!selectedApplication || actionSubmitting) return;
    setActionSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      await adminEmployeeApi.approveApplication(selectedApplication._id, {
        ...(adminRemarks.trim() ? { adminRemarks: adminRemarks.trim() } : {})
      });
      setFeedback({
        type: 'success',
        text: `Approved ${selectedApplication.fullName} as Department Employee.`
      });
      closeModal();
      await loadWorkspace();
      if (onChanged) onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Failed to approve application.'
      });
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleReject = async (e) => {
    e.preventDefault();
    if (!selectedApplication || actionSubmitting) return;
    if (rejectionReason.trim().length < 5) {
      setFeedback({
        type: 'error',
        text: 'Please enter a clear rejection reason (at least 5 characters).'
      });
      return;
    }

    setActionSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      await adminEmployeeApi.rejectApplication(selectedApplication._id, {
        rejectionReason: rejectionReason.trim(),
        ...(adminRemarks.trim() ? { adminRemarks: adminRemarks.trim() } : {})
      });
      setFeedback({
        type: 'success',
        text: `Rejected application for ${selectedApplication.fullName}.`
      });
      closeModal();
      await loadWorkspace();
      if (onChanged) onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Failed to reject application.'
      });
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleToggleEmployeeAccess = async (emp) => {
    setFeedback({ type: '', text: '' });
    try {
      const nextActive = !emp.isActive;
      await adminEmployeeApi.updateEmployeeAccess(emp._id, {
        isActive: nextActive,
        adminRemarks: nextActive ? 'Access restored by admin' : 'Access suspended by admin'
      });
      setFeedback({
        type: 'success',
        text: `${emp.name}'s department access is now ${nextActive ? 'Active' : 'Suspended'}.`
      });
      await loadWorkspace();
      if (onChanged) onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Failed to update employee access.'
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Department Employee Verification &amp; Staff</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Verify submitted official documents, approve or reject employee applications, and manage active department staff.
          </p>
        </div>

        <button
          type="button"
          onClick={loadWorkspace}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('PENDING')}
            className={`inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition ${
              activeTab === 'PENDING'
                ? 'bg-amber-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Pending Applications ({counts.pending})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('APPROVED')}
            className={`inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition ${
              activeTab === 'APPROVED'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Approved Employees ({counts.approved})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('REJECTED')}
            className={`inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition ${
              activeTab === 'REJECTED'
                ? 'bg-rose-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <XCircle className="w-3.5 h-3.5" />
            <span>Rejected Applications ({counts.rejected})</span>
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, staff ID..."
              className="pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
            />
          </div>

          <select
            aria-label="Filter by Department"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d._id} value={d._id}>
                {d.name} ({d.code})
              </option>
            ))}
          </select>
        </div>
      </div>

      {feedback.text && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs font-medium flex items-center space-x-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs">
          {error}
        </div>
      )}

      {/* Approved Department Staff Table */}
      {activeTab === 'APPROVED' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase font-semibold">
                <tr>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Staff ID &amp; Designation</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Account Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan="5" className="py-8 text-center text-slate-400">
                      Loading approved employees...
                    </td>
                  </tr>
                ) : employees.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="py-8 text-center text-slate-400">
                      No approved department employees found.
                    </td>
                  </tr>
                ) : (
                  employees.map((emp) => (
                    <tr key={emp._id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-2.5">
                          <UserAvatar user={emp} size="sm" />
                          <div>
                            <div className="font-bold text-slate-900">{emp.name}</div>
                            <div className="text-[11px] text-slate-500">{emp.email}</div>
                            {emp.phone && <div className="text-[11px] text-slate-400">{emp.phone}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{emp.employeeId || '—'}</div>
                        <div className="text-[11px] text-slate-500">{emp.designation || 'Staff'}</div>
                      </td>
                      <td className="py-3 px-4 font-medium text-indigo-700">
                        {emp.department ? `${emp.department.name} (${emp.department.code})` : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full border font-semibold ${
                            emp.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {emp.isActive ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        {emp.application?._id && (
                          <button
                            type="button"
                            onClick={() => openApplicationModal(emp.application._id)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded font-medium"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>History &amp; Docs</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleEmployeeAccess(emp)}
                          className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded font-medium border ${
                            emp.isActive
                              ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {emp.isActive ? <Ban className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                          <span>{emp.isActive ? 'Suspend' : 'Activate'}</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Pending or Rejected Applications Table */
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase font-semibold">
                <tr>
                  <th className="py-3 px-4">Applicant</th>
                  <th className="py-3 px-4">Employee ID &amp; Designation</th>
                  <th className="py-3 px-4">Requested Department</th>
                  <th className="py-3 px-4">Submitted</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="py-8 text-center text-slate-400">
                      Loading applications...
                    </td>
                  </tr>
                ) : applications.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-8 text-center text-slate-400">
                      No {activeTab.toLowerCase()} applications found.
                    </td>
                  </tr>
                ) : (
                  applications.map((app) => (
                    <tr key={app._id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{app.fullName}</div>
                        <div className="text-[11px] text-slate-500">{app.email}</div>
                        <div className="text-[11px] text-slate-400">{app.phone}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{app.employeeId}</div>
                        <div className="text-[11px] text-slate-500">{app.designation}</div>
                      </td>
                      <td className="py-3 px-4 font-medium text-indigo-700">
                        {app.requestedDepartment?.name} ({app.requestedDepartment?.code})
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        <div>{new Date(app.submittedAt || app.createdAt).toLocaleDateString()}</div>
                        {app.resubmittedAt && (
                          <div className="text-[11px] text-indigo-600 font-medium">
                            Resubmitted (Rev {app.revisionNumber})
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full border font-semibold ${
                            app.status === 'PENDING'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {app.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openApplicationModal(app._id)}
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect &amp; Verify</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Application Verification Modal */}
      {(selectedApplication || loadingDetails) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Inspect Department Employee Application"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50"
        >
          <div className="bg-white rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <ShieldAlert className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900">
                  Employee Verification Review
                </h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg"
                aria-label="Close application review modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {loadingDetails ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Loading applicant details and documents...
                </div>
              ) : (
                <>
                  <EmployeeApplicationDetails
                    application={selectedApplication}
                    fetchDocumentBlob={(docId, dl) =>
                      adminEmployeeApi.fetchDocumentBlob(selectedApplication._id, docId, dl)
                    }
                  />

                  {selectedApplication?.status === 'PENDING' && (
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-4">
                      <h4 className="text-sm font-bold text-slate-900">Verification Decision</h4>

                      <div>
                        <label
                          htmlFor="admin-verification-remarks"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Admin Remarks (Optional)
                        </label>
                        <textarea
                          id="admin-verification-remarks"
                          rows={2}
                          value={adminRemarks}
                          onChange={(e) => setAdminRemarks(e.target.value)}
                          placeholder="Notes recorded in verification audit log..."
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                        />
                      </div>

                      {showRejectBox ? (
                        <form onSubmit={handleReject} className="space-y-3 pt-1">
                          <div>
                            <label
                              htmlFor="admin-rejection-reason"
                              className="block text-xs font-semibold text-rose-700 mb-1"
                            >
                              Rejection Reason * (Applicant will see this and can resubmit)
                            </label>
                            <textarea
                              id="admin-rejection-reason"
                              required
                              minLength={5}
                              rows={2}
                              value={rejectionReason}
                              onChange={(e) => setRejectionReason(e.target.value)}
                              placeholder="Explain what document or detail is invalid or missing..."
                              className="w-full px-3 py-2 border border-rose-300 rounded-lg text-xs bg-white"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowRejectBox(false)}
                              className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-200 rounded-lg"
                            >
                              Cancel Reject
                            </button>
                            <button
                              type="submit"
                              disabled={actionSubmitting}
                              className="px-4 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg disabled:opacity-50"
                            >
                              {actionSubmitting ? 'Rejecting...' : 'Confirm Rejection'}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={actionSubmitting}
                            onClick={() => setShowRejectBox(true)}
                            className="inline-flex items-center space-x-1.5 px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold transition"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Reject Application</span>
                          </button>

                          <button
                            type="button"
                            disabled={actionSubmitting}
                            onClick={handleApprove}
                            className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold transition shadow-sm disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{actionSubmitting ? 'Approving...' : 'Approve & Activate Employee'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
