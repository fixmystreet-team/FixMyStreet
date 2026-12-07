import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { departmentsApi, employeeApplicationsApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import EmployeeApplicationDetails, {
  DOCUMENT_TYPE_LABELS
} from '../components/employees/EmployeeApplicationDetails';
import {
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  UploadCloud,
  FileText,
  Trash2,
  ArrowRight,
  Send
} from 'lucide-react';

const ALLOWED_DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_DOC_BYTES = 10 * 1024 * 1024;

export default function EmployeeApplicationStatus() {
  const { refreshUser } = useAuth();
  const [application, setApplication] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Edit / Resubmit form state
  const [isEditing, setIsEditing] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [designation, setDesignation] = useState('');
  const [requestedDepartment, setRequestedDepartment] = useState('');
  const [keepDocumentIds, setKeepDocumentIds] = useState([]);
  const [newAttachments, setNewAttachments] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [actionMessage, setActionMessage] = useState({ type: '', text: '' });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [appRes, deptRes] = await Promise.all([
        employeeApplicationsApi.getMine(),
        departmentsApi.listPublic().catch(() => ({ data: { data: { departments: [] } } }))
      ]);
      const app = appRes.data.data.application;
      setApplication(app);
      setDepartments(deptRes.data.data.departments || []);

      setFullName(app.fullName || '');
      setPhone(app.phone || '');
      setEmployeeId(app.employeeId || '');
      setDesignation(app.designation || '');
      setRequestedDepartment(app.requestedDepartment?._id || '');
      setKeepDocumentIds((app.documents || []).map((d) => d._id));
      setNewAttachments([]);
      await refreshUser().catch(() => {});
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load your department employee application.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleFileSelect = (e) => {
    setActionMessage({ type: '', text: '' });
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const totalAfterAdd = keepDocumentIds.length + newAttachments.length + files.length;
    if (totalAfterAdd > 5) {
      setActionMessage({ type: 'error', text: 'A maximum of 5 supporting documents can be attached.' });
      return;
    }

    const items = [];
    for (const file of files) {
      const ext = file.name.slice(((file.name.lastIndexOf('.') - 1) >>> 0) + 2).toLowerCase();
      if (!ALLOWED_DOC_TYPES.includes(file.type) && !['pdf', 'jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
        setActionMessage({ type: 'error', text: `Unsupported document format: ${file.name}` });
        return;
      }
      if (file.size > MAX_DOC_BYTES) {
        setActionMessage({ type: 'error', text: `${file.name} exceeds the 10 MB limit.` });
        return;
      }
      items.push({ file, documentType: 'OTHER' });
    }
    setNewAttachments((prev) => [...prev, ...items]);
    e.target.value = '';
  };

  const toggleKeepDocument = (docId) => {
    setKeepDocumentIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleResubmit = async (e) => {
    e.preventDefault();
    setActionMessage({ type: '', text: '' });

    if (keepDocumentIds.length + newAttachments.length === 0) {
      setActionMessage({
        type: 'error',
        text: 'At least one supporting document must remain attached for verification.'
      });
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('fullName', fullName.trim());
      formData.append('phone', phone.trim());
      formData.append('employeeId', employeeId.trim());
      formData.append('designation', designation.trim());
      formData.append('requestedDepartment', requestedDepartment);
      formData.append('keepDocumentIds', JSON.stringify(keepDocumentIds));
      if (newAttachments.length > 0) {
        formData.append(
          'documentTypes',
          JSON.stringify(newAttachments.map((a) => a.documentType))
        );
        newAttachments.forEach((a) => formData.append('documents', a.file));
      }

      const res = await employeeApplicationsApi.resubmitMine(formData);
      const updated = res.data.data.application;
      setApplication(updated);
      setIsEditing(false);
      setNewAttachments([]);
      setKeepDocumentIds((updated.documents || []).map((d) => d._id));
      await refreshUser().catch(() => {});
      setActionMessage({
        type: 'success',
        text: 'Application resubmitted successfully and returned to Pending Admin Review.'
      });
    } catch (err) {
      setActionMessage({
        type: 'error',
        text:
          err.response?.data?.errors?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to resubmit application.'
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="py-20 text-center text-slate-500 text-sm">Loading application status...</div>;
  }

  if (error || !application) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="p-6 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 space-y-3">
          <div className="flex items-center space-x-2 font-bold">
            <AlertCircle className="w-5 h-5" />
            <span>{error || 'No employee application found'}</span>
          </div>
          <Link
            to="/employee/register"
            className="inline-flex items-center space-x-1.5 text-sm font-semibold text-emerald-700 hover:underline"
          >
            <span>Submit a Department Employee Application</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Employee Verification Application
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Track administrator verification status, review remarks, and resubmit if corrections are requested.
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Status</span>
        </button>
      </div>

      {/* Status Banner */}
      {application.status === 'PENDING' && (
        <div className="p-5 bg-amber-50 border border-amber-200 rounded-xl flex items-start space-x-3">
          <Clock className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-bold text-amber-900">Verification Pending Administrator Approval</h2>
            <p className="text-xs text-amber-800 mt-1">
              Your application is currently awaiting Admin review. Department Workspace and complaint management features remain locked until approval.
            </p>
          </div>
        </div>
      )}

      {application.status === 'APPROVED' && (
        <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start space-x-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-emerald-900">Application Approved — Department Access Active</h2>
              <p className="text-xs text-emerald-800 mt-1">
                You are authorized as a Department Employee for {application.requestedDepartment?.name}.
              </p>
            </div>
          </div>
          <Link
            to="/department"
            className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition shadow-sm"
          >
            <span>Open Department Workspace</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}

      {application.status === 'REJECTED' && (
        <div className="p-5 bg-rose-50 border border-rose-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start space-x-3">
            <XCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-rose-900">Application Rejected — Corrections Required</h2>
              <p className="text-xs text-rose-800 mt-1">
                Reason: <strong>{application.rejectionReason}</strong>
              </p>
              {application.adminRemarks && (
                <p className="text-xs text-rose-700 mt-0.5">Remarks: {application.adminRemarks}</p>
              )}
            </div>
          </div>
          {!isEditing && (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-lg transition shadow-sm"
            >
              Edit &amp; Resubmit Application
            </button>
          )}
        </div>
      )}

      {actionMessage.text && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      {/* Resubmission Form (only when REJECTED and editing) */}
      {isEditing && application.status === 'REJECTED' && (
        <form
          onSubmit={handleResubmit}
          className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">Correct Details &amp; Resubmit</h3>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="resub-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Full Name *
              </label>
              <input
                id="resub-name"
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label htmlFor="resub-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                Phone Number *
              </label>
              <input
                id="resub-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label htmlFor="resub-emp-id" className="block text-xs font-semibold text-slate-700 mb-1">
                Employee ID *
              </label>
              <input
                id="resub-emp-id"
                type="text"
                required
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label htmlFor="resub-designation" className="block text-xs font-semibold text-slate-700 mb-1">
                Designation *
              </label>
              <input
                id="resub-designation"
                type="text"
                required
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="resub-dept" className="block text-xs font-semibold text-slate-700 mb-1">
                Requested Department *
              </label>
              <select
                id="resub-dept"
                required
                value={requestedDepartment}
                onChange={(e) => setRequestedDepartment(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Manage existing documents + upload replacements */}
          <div className="space-y-3">
            <span className="block text-xs font-semibold text-slate-700">
              Retained Existing Documents (uncheck any rejected/outdated file to remove)
            </span>
            <div className="space-y-2">
              {(application.documents || []).map((doc) => {
                const kept = keepDocumentIds.includes(doc._id);
                return (
                  <label
                    key={doc._id}
                    className={`flex items-center justify-between p-2.5 rounded-lg border text-xs cursor-pointer ${
                      kept ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200 opacity-60'
                    }`}
                  >
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        checked={kept}
                        onChange={() => toggleKeepDocument(doc._id)}
                      />
                      <span className="font-semibold text-slate-800">{doc.originalFilename}</span>
                      <span className="text-slate-500">({DOCUMENT_TYPE_LABELS[doc.documentType] || doc.documentType})</span>
                    </div>
                    <span className="text-[11px] font-medium">{kept ? 'Keeping' : 'Will remove'}</span>
                  </label>
                );
              })}
            </div>

            <div>
              <label className="inline-flex items-center space-x-2 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer">
                <UploadCloud className="w-4 h-4" />
                <span>Upload Additional / Replacement Documents</span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>

              {newAttachments.length > 0 && (
                <div className="mt-2 space-y-2">
                  {newAttachments.map((item, idx) => (
                    <div
                      key={`${item.file.name}-${idx}`}
                      className="flex items-center justify-between p-2.5 bg-white border border-slate-200 rounded-lg text-xs"
                    >
                      <div className="flex items-center space-x-2">
                        <FileText className="w-4 h-4 text-slate-500" />
                        <span className="font-medium text-slate-800">{item.file.name}</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <select
                          value={item.documentType}
                          onChange={(e) =>
                            setNewAttachments((prev) =>
                              prev.map((a, i) => (i === idx ? { ...a, documentType: e.target.value } : a))
                            )
                          }
                          className="px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                        >
                          {Object.entries(DOCUMENT_TYPE_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setNewAttachments((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center space-x-1.5 px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Resubmitting...' : 'Resubmit for Admin Review'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Detailed View */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8">
        <EmployeeApplicationDetails
          application={application}
          fetchDocumentBlob={(docId, dl) => employeeApplicationsApi.fetchMyDocumentBlob(docId, dl)}
        />
      </div>
    </div>
  );
}
