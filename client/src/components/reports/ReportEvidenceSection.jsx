import React, { useState } from 'react';
import {
  Camera,
  Upload,
  Trash2,
  Lock,
  Loader2,
  AlertCircle,
  ImageOff
} from 'lucide-react';

const EVIDENCE_TYPE_LABELS = {
  BEFORE: 'Before Repair',
  AFTER: 'After Repair',
  COMPLETION: 'Completed Work',
  OTHER: 'Supporting Photo'
};

export default function ReportEvidenceSection({
  evidence,
  loading,
  error,
  isAdmin = false,
  canUpload = false,
  onUploadEvidence,
  onDeleteEvidence
}) {
  const showUploadForm = Boolean(isAdmin || canUpload);
  const showInternalBadge = Boolean(isAdmin || canUpload);
  const [selectedFile, setSelectedFile] = useState(null);
  const [evidenceType, setEvidenceType] = useState('COMPLETION');
  const [visibility, setVisibility] = useState('PUBLIC');
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [brokenImages, setBrokenImages] = useState({});

  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;
    setUploadError('');
    if (file) {
      const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (!allowed.includes(file.type)) {
        setUploadError('Only JPEG, JPG, PNG, or WebP images are supported.');
        setSelectedFile(null);
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setUploadError('Evidence file size must be 15 MB or smaller.');
        setSelectedFile(null);
        return;
      }
    }
    setSelectedFile(file);
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError('Please select an evidence photo to upload.');
      return;
    }

    setUploading(true);
    setUploadError('');
    try {
      const formData = new FormData();
      formData.append('evidence', selectedFile);
      formData.append('evidenceType', evidenceType);
      formData.append('visibility', visibility);
      if (caption.trim()) {
        formData.append('caption', caption.trim());
      }
      await onUploadEvidence(formData);
      setSelectedFile(null);
      setCaption('');
      setEvidenceType('COMPLETION');
      setVisibility('PUBLIC');
      e.target.reset();
    } catch (err) {
      setUploadError(err.response?.data?.message || 'Failed to upload resolution evidence.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (evidenceId) => {
    setUploadError('');
    try {
      await onDeleteEvidence(evidenceId);
    } catch (err) {
      setUploadError(err.response?.data?.message || 'Failed to delete evidence attachment.');
    }
  };

  return (
    <section
      aria-labelledby="resolution-evidence-heading"
      className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
    >
      <div className="p-6 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5">
          <Camera className="w-5 h-5 text-emerald-600" />
          <div>
            <h2 id="resolution-evidence-heading" className="text-base font-bold text-slate-900">
              Resolution Evidence
            </h2>
            <p className="text-xs text-slate-500">
              Before-and-after inspection photographs and completed municipal repair proof.
            </p>
          </div>
        </div>
        <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
          {evidence.length} {evidence.length === 1 ? 'attachment' : 'attachments'}
        </span>
      </div>

      <div className="p-6 space-y-6">
        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="py-8 flex items-center justify-center space-x-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
            <span>Loading resolution evidence...</span>
          </div>
        ) : evidence.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            No resolution evidence attachments have been uploaded yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {evidence.map((item) => (
              <div
                key={item._id}
                className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col"
              >
                <div className="bg-slate-100 h-44 flex items-center justify-center overflow-hidden">
                  {brokenImages[item._id] ? (
                    <div className="flex flex-col items-center text-slate-400 text-xs">
                      <ImageOff className="w-6 h-6 mb-1" />
                      <span>Preview unavailable</span>
                    </div>
                  ) : (
                    <img
                      src={item.url}
                      alt={item.caption || EVIDENCE_TYPE_LABELS[item.evidenceType] || 'Resolution Evidence'}
                      className="w-full h-full object-cover"
                      onError={() => setBrokenImages((prev) => ({ ...prev, [item._id]: true }))}
                    />
                  )}
                </div>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2 bg-white">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {EVIDENCE_TYPE_LABELS[item.evidenceType] || item.evidenceType}
                      </span>
                      {showInternalBadge && item.visibility === 'INTERNAL' && (
                        <span className="inline-flex items-center space-x-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                          <Lock className="w-3 h-3" />
                          <span>Internal</span>
                        </span>
                      )}
                    </div>
                    {item.caption && (
                      <p className="mt-2 text-xs text-slate-700">{item.caption}</p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {item.uploadedBy?.name || 'Municipal Admin'} &bull;{' '}
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        aria-label="Delete evidence"
                        onClick={() => handleDelete(item._id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Admin / Dept Employee Resolution Evidence Upload Form */}
        {showUploadForm && (
          <form
            onSubmit={handleUploadSubmit}
            className="pt-4 border-t border-slate-100 space-y-3 bg-slate-50/60 p-4 rounded-xl border"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Upload Resolution Evidence
            </h3>

            {uploadError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs text-rose-700">
                {uploadError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="evidence-file-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Evidence Image *
                </label>
                <input
                  id="evidence-file-input"
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="block w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100"
                />
              </div>

              <div>
                <label htmlFor="evidence-type-select" className="block text-xs font-medium text-slate-700 mb-1">
                  Evidence Type
                </label>
                <select
                  id="evidence-type-select"
                  value={evidenceType}
                  onChange={(e) => setEvidenceType(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                >
                  <option value="COMPLETION">Completed Work</option>
                  <option value="BEFORE">Before Repair</option>
                  <option value="AFTER">After Repair</option>
                  <option value="OTHER">Supporting Photo</option>
                </select>
              </div>

              <div>
                <label htmlFor="evidence-visibility-select" className="block text-xs font-medium text-slate-700 mb-1">
                  Visibility
                </label>
                <select
                  id="evidence-visibility-select"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                >
                  <option value="PUBLIC">Public (Citizen Visible)</option>
                  <option value="INTERNAL">Internal (Admins Only)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="evidence-caption-input" className="block text-xs font-medium text-slate-700 mb-1">
                Caption / Description
              </label>
              <input
                id="evidence-caption-input"
                type="text"
                maxLength={500}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="e.g. Asphalt resurfacing completed and road reopened"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={uploading}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{uploading ? 'Uploading...' : 'Upload Evidence'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
