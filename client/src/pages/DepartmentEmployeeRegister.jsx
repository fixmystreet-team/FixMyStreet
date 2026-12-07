import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { departmentsApi, employeeApplicationsApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { DOCUMENT_TYPE_LABELS } from '../components/employees/EmployeeApplicationDetails';
import {
  Briefcase,
  UploadCloud,
  FileText,
  Trash2,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  ShieldCheck
} from 'lucide-react';

const ALLOWED_DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp'];
const MAX_DOC_BYTES = 10 * 1024 * 1024;
const MAX_DOC_FILES = 5;

export default function DepartmentEmployeeRegister() {
  const navigate = useNavigate();
  const { updateSession } = useAuth();

  const [departments, setDepartments] = useState([]);
  const [loadingDepts, setLoadingDepts] = useState(true);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [designation, setDesignation] = useState('');
  const [requestedDepartment, setRequestedDepartment] = useState('');

  // [{ file, documentType }]
  const [attachments, setAttachments] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    departmentsApi
      .listPublic()
      .then((res) => {
        const list = res.data.data.departments || [];
        setDepartments(list);
        if (list.length > 0) {
          setRequestedDepartment(list[0]._id);
        }
      })
      .catch(() => {
        setError('Unable to load municipal departments. Please refresh and try again.');
      })
      .finally(() => setLoadingDepts(false));
  }, []);

  const handleFilesSelected = (e) => {
    setError('');
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;

    if (attachments.length + selected.length > MAX_DOC_FILES) {
      setError(`You can upload a maximum of ${MAX_DOC_FILES} supporting documents.`);
      return;
    }

    const nextItems = [];
    for (const file of selected) {
      const ext = file.name.slice(((file.name.lastIndexOf('.') - 1) >>> 0) + 2).toLowerCase();
      if (!ALLOWED_DOC_TYPES.includes(file.type) && !ALLOWED_EXTENSIONS.includes(ext)) {
        setError(`Unsupported file "${file.name}". Only PDF, JPEG, PNG, and WebP files are allowed.`);
        return;
      }
      if (file.size > MAX_DOC_BYTES) {
        setError(`"${file.name}" exceeds the 10 MB per-document limit.`);
        return;
      }
      nextItems.push({
        file,
        documentType: attachments.length === 0 && nextItems.length === 0 ? 'EMPLOYEE_ID_CARD' : 'APPOINTMENT_LETTER'
      });
    }

    setAttachments((prev) => [...prev, ...nextItems]);
    e.target.value = '';
  };

  const handleDocTypeChange = (index, docType) => {
    setAttachments((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, documentType: docType } : item))
    );
  };

  const handleRemoveAttachment = (index) => {
    setAttachments((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('Password and confirmation password do not match.');
      return;
    }

    if (attachments.length === 0) {
      setError('Please upload at least one official supporting document (ID card or appointment letter).');
      return;
    }

    if (!requestedDepartment) {
      setError('Please select a municipal department.');
      return;
    }

    setSubmitting(true);
    setUploadProgress(15);

    try {
      const formData = new FormData();
      formData.append('fullName', fullName.trim());
      formData.append('email', email.trim());
      formData.append('phone', phone.trim());
      formData.append('password', password);
      formData.append('confirmPassword', confirmPassword);
      formData.append('employeeId', employeeId.trim());
      formData.append('designation', designation.trim());
      formData.append('requestedDepartment', requestedDepartment);
      formData.append(
        'documentTypes',
        JSON.stringify(attachments.map((item) => item.documentType))
      );
      attachments.forEach((item) => {
        formData.append('documents', item.file);
      });

      const res = await employeeApplicationsApi.submit(formData, (progressEvent) => {
        if (progressEvent.total) {
          const pct = Math.round((progressEvent.loaded * 85) / progressEvent.total);
          setUploadProgress(Math.max(15, pct));
        }
      });

      setUploadProgress(100);
      const { user: applicantUser, token } = res.data.data;
      updateSession(applicantUser, token);
      navigate('/employee/application-status');
    } catch (err) {
      setError(
        err.response?.data?.errors?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to submit employee application.'
      );
      setUploadProgress(0);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <Link
        to="/login"
        className="inline-flex items-center space-x-1.5 text-sm text-slate-500 hover:text-slate-800 mb-6 font-medium"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Sign In</span>
      </Link>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-6 sm:p-8 border-b border-slate-100 bg-slate-900 text-white">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              <Briefcase className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Department Employee Registration</h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                Submit your official employment details and supporting documents for Administrator verification.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-8">
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start space-x-2.5">
            <ShieldCheck className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
            <span>
              Department workspace access is granted <strong>only after a Municipal Administrator verifies and approves</strong> your submitted documents.
            </span>
          </div>

          {error && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-sm flex items-start space-x-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Section 1: Personal & Account Information */}
          <div className="space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-2">
              1. Personal &amp; Account Credentials
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="emp-full-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="emp-full-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  placeholder="e.g. Suresh Verma"
                />
              </div>

              <div>
                <label htmlFor="emp-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Official Email Address *
                </label>
                <input
                  id="emp-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  placeholder="suresh@city.gov"
                />
              </div>

              <div>
                <label htmlFor="emp-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Phone Number *
                </label>
                <input
                  id="emp-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  placeholder="+91 9876543210"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="emp-password" className="block text-xs font-semibold text-slate-700 mb-1">
                  Password *
                </label>
                <input
                  id="emp-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  placeholder="Minimum 8 characters"
                />
              </div>

              <div>
                <label htmlFor="emp-confirm-password" className="block text-xs font-semibold text-slate-700 mb-1">
                  Confirm Password *
                </label>
                <input
                  id="emp-confirm-password"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  placeholder="Re-enter password"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Municipal Employment Details */}
          <div className="space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-2">
              2. Municipal Employment Details
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="emp-staff-id" className="block text-xs font-semibold text-slate-700 mb-1">
                  Employee / Staff ID *
                </label>
                <input
                  id="emp-staff-id"
                  type="text"
                  required
                  minLength={2}
                  maxLength={50}
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  placeholder="PWD-2041"
                />
              </div>

              <div>
                <label htmlFor="emp-designation" className="block text-xs font-semibold text-slate-700 mb-1">
                  Designation / Title *
                </label>
                <input
                  id="emp-designation"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  placeholder="Junior Field Engineer"
                />
              </div>

              <div>
                <label htmlFor="emp-department" className="block text-xs font-semibold text-slate-700 mb-1">
                  Requested Department *
                </label>
                <select
                  id="emp-department"
                  required
                  disabled={loadingDepts}
                  value={requestedDepartment}
                  onChange={(e) => setRequestedDepartment(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                >
                  {departments.length === 0 ? (
                    <option value="">Loading departments...</option>
                  ) : (
                    departments.map((d) => (
                      <option key={d._id} value={d._id}>
                        {d.name} ({d.code})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: Supporting Document Uploads */}
          <div className="space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-2">
              3. Supporting Verification Documents *
            </h2>

            <div className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50/70">
              <UploadCloud className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
              <p className="text-xs sm:text-sm font-medium text-slate-700">
                Upload Employee ID Card, Appointment Letter, or Department Authorization Letter
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Accepted formats: PDF, JPEG, PNG, WebP • Max 10 MB per document • Up to 5 files
              </p>
              <label className="mt-4 inline-flex items-center space-x-2 px-4 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer transition shadow-2xs">
                <span>Select Documents</span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  onChange={handleFilesSelected}
                  className="hidden"
                />
              </label>
            </div>

            {attachments.length > 0 && (
              <div className="space-y-2.5">
                {attachments.map((item, idx) => (
                  <div
                    key={`${item.file.name}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white border border-slate-200 rounded-lg"
                  >
                    <div className="flex items-center space-x-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-slate-500 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">{item.file.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {Math.max(1, Math.round(item.file.size / 1024))} KB
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2">
                      <select
                        aria-label={`Document type for ${item.file.name}`}
                        value={item.documentType}
                        onChange={(e) => handleDocTypeChange(idx, e.target.value)}
                        className="px-2.5 py-1 border border-slate-300 rounded text-xs bg-white"
                      >
                        {Object.entries(DOCUMENT_TYPE_LABELS).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(idx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded transition"
                        title="Remove document"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {uploadProgress > 0 && submitting && (
              <div className="space-y-1">
                <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-emerald-600 h-2 transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 text-right">Uploading verification documents ({uploadProgress}%)...</p>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              Already applied?{' '}
              <Link to="/login" className="text-emerald-600 font-semibold hover:underline">
                Sign in to check status
              </Link>
            </span>

            <button
              type="submit"
              disabled={submitting || loadingDepts}
              className="inline-flex items-center space-x-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-lg transition shadow-sm disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Submitting Application...' : 'Submit Verification Application'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
