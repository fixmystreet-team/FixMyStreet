import React, { useState, useEffect } from 'react';
import {
  FileText,
  Eye,
  Download,
  Clock,
  CheckCircle2,
  XCircle,
  Building,
  UserCheck,
  History,
  Loader2,
  X,
  AlertCircle
} from 'lucide-react';

export const DOCUMENT_TYPE_LABELS = {
  EMPLOYEE_ID_CARD: 'Employee ID Card',
  APPOINTMENT_LETTER: 'Appointment Letter',
  AUTHORIZATION_LETTER: 'Department Authorization Letter',
  OTHER: 'Supporting Document'
};

export const APPLICATION_STATUS_META = {
  PENDING: {
    label: 'Pending Verification',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: Clock
  },
  APPROVED: {
    label: 'Approved',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: CheckCircle2
  },
  REJECTED: {
    label: 'Rejected',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    icon: XCircle
  }
};

export default function EmployeeApplicationDetails({
  application,
  fetchDocumentBlob,
  showEmail = true
}) {
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [loadingDocId, setLoadingDocId] = useState('');
  const [docError, setDocError] = useState('');

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  if (!application) return null;

  const statusMeta = APPLICATION_STATUS_META[application.status] || APPLICATION_STATUS_META.PENDING;
  const StatusIcon = statusMeta.icon;

  const handleViewDocument = async (doc, download = false) => {
    if (!fetchDocumentBlob) return;
    setDocError('');
    setLoadingDocId(doc._id);
    try {
      const res = await fetchDocumentBlob(doc._id, download);
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: doc.mimeType });
      const url = URL.createObjectURL(blob);

      if (download) {
        const link = document.createElement('a');
        link.href = url;
        link.download = doc.originalFilename || 'verification-document';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } else {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(url);
        setPreviewDoc(doc);
      }
    } catch (err) {
      setDocError(err.response?.data?.message || 'Failed to load verification document securely.');
    } finally {
      setLoadingDocId('');
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setPreviewDoc(null);
  };

  return (
    <div className="space-y-6">
      {/* Identity & Employment Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
        <div>
          <span className="text-[11px] font-semibold uppercase text-slate-400">Applicant Full Name</span>
          <p className="text-sm font-bold text-slate-900 mt-0.5">{application.fullName}</p>
        </div>

        <div>
          <span className="text-[11px] font-semibold uppercase text-slate-400">Verification Status</span>
          <div className="mt-1">
            <span className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusMeta.badgeClass}`}>
              <StatusIcon className="w-3.5 h-3.5" />
              <span>{statusMeta.label}</span>
            </span>
          </div>
        </div>

        {showEmail && (
          <div>
            <span className="text-[11px] font-semibold uppercase text-slate-400">Email Address</span>
            <p className="text-xs font-medium text-slate-700 mt-0.5">{application.email}</p>
          </div>
        )}

        <div>
          <span className="text-[11px] font-semibold uppercase text-slate-400">Phone Number</span>
          <p className="text-xs font-medium text-slate-700 mt-0.5">{application.phone}</p>
        </div>

        <div>
          <span className="text-[11px] font-semibold uppercase text-slate-400">Employee / Staff ID</span>
          <p className="text-sm font-semibold text-slate-800 mt-0.5">{application.employeeId}</p>
        </div>

        <div>
          <span className="text-[11px] font-semibold uppercase text-slate-400">Designation</span>
          <p className="text-sm font-medium text-slate-800 mt-0.5">{application.designation}</p>
        </div>

        <div>
          <span className="text-[11px] font-semibold uppercase text-slate-400">Requested Department</span>
          <p className="text-sm font-semibold text-indigo-700 mt-0.5 flex items-center space-x-1.5">
            <Building className="w-4 h-4" />
            <span>
              {application.requestedDepartment?.name}
              {application.requestedDepartment?.code ? ` (${application.requestedDepartment.code})` : ''}
            </span>
          </p>
        </div>

        <div>
          <span className="text-[11px] font-semibold uppercase text-slate-400">Submission Timeline</span>
          <p className="text-xs text-slate-600 mt-0.5">
            Submitted: {new Date(application.submittedAt || application.createdAt).toLocaleString()}
          </p>
          {application.resubmittedAt && (
            <p className="text-xs text-indigo-700 mt-0.5">
              Resubmitted (Rev {application.revisionNumber}): {new Date(application.resubmittedAt).toLocaleString()}
            </p>
          )}
        </div>
      </div>

      {/* Review Decision / Remarks */}
      {(application.rejectionReason || application.adminRemarks || application.reviewedAt) && (
        <div
          className={`p-4 rounded-xl border ${
            application.status === 'REJECTED'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : application.status === 'APPROVED'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-bold uppercase tracking-wider flex items-center space-x-1.5">
              <UserCheck className="w-4 h-4" />
              <span>Administrative Review Decision</span>
            </span>
            {application.reviewedAt && (
              <span className="text-[11px] opacity-80">
                Reviewed {new Date(application.reviewedAt).toLocaleString()}
                {application.reviewedBy?.name ? ` by ${application.reviewedBy.name}` : ''}
              </span>
            )}
          </div>
          {application.rejectionReason && (
            <p className="text-xs font-semibold mt-1">
              Rejection Reason: {application.rejectionReason}
            </p>
          )}
          {application.adminRemarks && (
            <p className="text-xs mt-1">Remarks: {application.adminRemarks}</p>
          )}
        </div>
      )}

      {/* Supporting Verification Documents */}
      <div>
        <h4 className="text-sm font-bold text-slate-900 mb-2">
          Supporting Verification Documents ({application.documents?.length || 0})
        </h4>

        {docError && (
          <div className="mb-3 p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{docError}</span>
          </div>
        )}

        {!application.documents || application.documents.length === 0 ? (
          <p className="text-xs text-slate-500 p-3 bg-slate-50 border border-slate-200 rounded-lg">
            No supporting documents attached.
          </p>
        ) : (
          <div className="space-y-2">
            {application.documents.map((doc) => (
              <div
                key={doc._id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white border border-slate-200 rounded-lg"
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <div className="p-2 rounded-lg bg-slate-100 text-slate-600">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{doc.originalFilename}</p>
                    <p className="text-[11px] text-slate-500">
                      {DOCUMENT_TYPE_LABELS[doc.documentType] || doc.documentType} •{' '}
                      {Math.max(1, Math.round((doc.fileSizeBytes || 0) / 1024))} KB
                    </p>
                  </div>
                </div>

                {fetchDocumentBlob && (
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      disabled={loadingDocId === doc._id}
                      onClick={() => handleViewDocument(doc, false)}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded transition disabled:opacity-50"
                    >
                      {loadingDocId === doc._id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      disabled={loadingDocId === doc._id}
                      onClick={() => handleViewDocument(doc, true)}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded transition disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Secure Document Preview Modal */}
      {previewDoc && previewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Document Preview"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50"
        >
          <div className="bg-white rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h5 className="text-sm font-bold text-slate-900">{previewDoc.originalFilename}</h5>
                <p className="text-[11px] text-slate-500">
                  {DOCUMENT_TYPE_LABELS[previewDoc.documentType] || previewDoc.documentType}
                </p>
              </div>
              <button
                type="button"
                onClick={closePreview}
                className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg"
                aria-label="Close document preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex-1 overflow-auto bg-slate-100 flex items-center justify-center">
              {previewDoc.mimeType === 'application/pdf' ? (
                <iframe
                  title={previewDoc.originalFilename}
                  src={previewUrl}
                  className="w-full h-[65vh] rounded border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt={previewDoc.originalFilename}
                  className="max-h-[65vh] w-auto rounded border border-slate-200 bg-white object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Revision & Verification History */}
      {Array.isArray(application.history) && application.history.length > 0 && (
        <div>
          <h4 className="text-sm font-bold text-slate-900 mb-2 flex items-center space-x-1.5">
            <History className="w-4 h-4 text-slate-500" />
            <span>Application Revision History ({application.history.length})</span>
          </h4>
          <div className="space-y-2">
            {[...application.history].reverse().map((entry, idx) => (
              <div
                key={`${entry.revisionNumber}-${entry.action}-${idx}`}
                className="p-3 rounded-lg border border-slate-200 bg-white text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    Revision #{entry.revisionNumber} — {entry.action}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {new Date(entry.actedAt).toLocaleString()}
                    {entry.actedBy?.name ? ` • ${entry.actedBy.name}` : ''}
                  </span>
                </div>
                <p className="text-slate-600">
                  Dept: {entry.requestedDepartment?.name || '—'} • Employee ID: {entry.employeeId} • Designation: {entry.designation}
                </p>
                {entry.rejectionReason && (
                  <p className="text-rose-700 font-medium">Rejection Reason: {entry.rejectionReason}</p>
                )}
                {entry.adminRemarks && (
                  <p className="text-slate-600">Admin Remarks: {entry.adminRemarks}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
