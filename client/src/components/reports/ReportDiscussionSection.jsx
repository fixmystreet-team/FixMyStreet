import React, { useState } from 'react';
import {
  MessageSquare,
  Send,
  Lock,
  Globe,
  Pencil,
  Trash2,
  Loader2,
  AlertCircle
} from 'lucide-react';

export default function ReportDiscussionSection({
  comments,
  loading,
  error,
  currentUser,
  onAddComment,
  onUpdateComment,
  onDeleteComment
}) {
  const isAdmin = currentUser?.role === 'ADMIN';
  const isEmployee = currentUser?.role === 'DEPARTMENT_EMPLOYEE';
  const isStaff = isAdmin || isEmployee;
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState('PUBLIC');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Inline edit state
  const [editingId, setEditingId] = useState(null);
  const [editBody, setEditBody] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) {
      setFormError('Please enter a message before submitting.');
      return;
    }
    setFormError('');
    setSubmitting(true);
    try {
      await onAddComment({
        body: trimmed,
        ...(isStaff ? { visibility } : {})
      });
      setBody('');
      setVisibility('PUBLIC');
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to post comment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (commentId) => {
    const trimmed = editBody.trim();
    if (!trimmed) return;
    setSavingEdit(true);
    setFormError('');
    try {
      await onUpdateComment(commentId, { body: trimmed });
      setEditingId(null);
      setEditBody('');
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to update comment.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (commentId) => {
    setFormError('');
    try {
      await onDeleteComment(commentId);
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to delete comment.');
    }
  };

  return (
    <section
      aria-labelledby="complaint-discussion-heading"
      className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
    >
      <div className="p-6 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5">
          <MessageSquare className="w-5 h-5 text-emerald-600" />
          <div>
            <h2 id="complaint-discussion-heading" className="text-base font-bold text-slate-900">
              Discussion and Comments
            </h2>
            <p className="text-xs text-slate-500">
              {isStaff
                ? 'Communicate publicly with the citizen or record internal staff notes.'
                : 'Ask questions or share updates directly with the municipal response team.'}
            </p>
          </div>
        </div>
        <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
          {comments.length} {comments.length === 1 ? 'message' : 'messages'}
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
            <span>Loading discussion...</span>
          </div>
        ) : comments.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            No discussion comments yet. Start the conversation below.
          </p>
        ) : (
          <div className="space-y-3.5">
            {comments.map((comment) => {
              const isInternal = comment.visibility === 'INTERNAL';
              const isFromStaff =
                comment.authorRole === 'ADMIN' || comment.authorRole === 'DEPARTMENT_EMPLOYEE';
              const isOwn =
                currentUser &&
                comment.author?._id &&
                (comment.author._id === currentUser._id || comment.author._id === currentUser.id);
              const canModify = isAdmin || (isOwn && (!isInternal || isEmployee));

              return (
                <article
                  key={comment._id}
                  className={`p-4 rounded-xl border ${
                    isInternal
                      ? 'bg-amber-50/80 border-amber-200'
                      : isFromStaff
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {comment.author?.name ||
                          (comment.authorRole === 'DEPARTMENT_EMPLOYEE'
                            ? 'Department Staff'
                            : comment.authorRole === 'ADMIN'
                            ? 'Municipal Admin'
                            : 'Citizen')}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                          isFromStaff
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {comment.authorRole === 'DEPARTMENT_EMPLOYEE'
                          ? 'Department Staff'
                          : comment.authorRole === 'ADMIN'
                          ? 'Municipal Team'
                          : 'Citizen'}
                      </span>
                      {isStaff && isInternal && (
                        <span className="inline-flex items-center space-x-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900">
                          <Lock className="w-3 h-3" />
                          <span>Internal Note</span>
                        </span>
                      )}
                      {isStaff && !isInternal && (
                        <span className="inline-flex items-center space-x-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200">
                          <Globe className="w-3 h-3" />
                          <span>Public</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center space-x-2">
                      <time className="text-[11px] text-slate-400">
                        {new Date(comment.createdAt).toLocaleString()}
                        {comment.isEdited ? ' (edited)' : ''}
                      </time>
                      {canModify && editingId !== comment._id && (
                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            aria-label="Edit comment"
                            onClick={() => {
                              setEditingId(comment._id);
                              setEditBody(comment.body);
                            }}
                            className="p-1 text-slate-400 hover:text-slate-700 rounded"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete comment"
                            onClick={() => handleDelete(comment._id)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {editingId === comment._id ? (
                    <div className="mt-3 space-y-2">
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={editBody}
                        onChange={(e) => setEditBody(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <div className="flex justify-end space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditBody('');
                          }}
                          className="px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200/60 rounded"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingEdit || !editBody.trim()}
                          onClick={() => handleSaveEdit(comment._id)}
                          className="px-3 py-1 text-xs font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {savingEdit ? 'Saving...' : 'Save Edit'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-slate-700 whitespace-pre-line">{comment.body}</p>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* Comment Composer */}
        <form onSubmit={handleSubmit} className="pt-4 border-t border-slate-100 space-y-3">
          {formError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
              {formError}
            </div>
          )}

          {isStaff && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-slate-700">Visibility:</span>
              <label className="inline-flex items-center space-x-1.5 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="comment-visibility"
                  value="PUBLIC"
                  checked={visibility === 'PUBLIC'}
                  onChange={() => setVisibility('PUBLIC')}
                  className="text-emerald-600 focus:ring-emerald-500"
                />
                <span className="font-medium text-slate-700">Public Reply (Visible to Citizen)</span>
              </label>
              <label className="inline-flex items-center space-x-1.5 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="comment-visibility"
                  value="INTERNAL"
                  checked={visibility === 'INTERNAL'}
                  onChange={() => setVisibility('INTERNAL')}
                  className="text-amber-600 focus:ring-amber-500"
                />
                <span className="font-medium text-amber-800">
                  {isAdmin ? 'Internal Note (Admins Only)' : 'Internal Note (Staff Only)'}
                </span>
              </label>
            </div>
          )}

          <div>
            <label htmlFor="discussion-comment-input" className="sr-only">
              Write a comment
            </label>
            <textarea
              id="discussion-comment-input"
              rows={3}
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={
                isStaff && visibility === 'INTERNAL'
                  ? 'Write an internal staff note (hidden from citizen)...'
                  : 'Write a public comment or update...'
              }
              className={`w-full px-3.5 py-2.5 border rounded-lg text-sm focus:outline-none focus:ring-2 ${
                isStaff && visibility === 'INTERNAL'
                  ? 'border-amber-300 bg-amber-50/40 focus:ring-amber-500'
                  : 'border-slate-300 bg-white focus:ring-emerald-500'
              }`}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400">{body.length}/2000 characters</span>
            <button
              type="submit"
              disabled={submitting || !body.trim()}
              className={`inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg transition disabled:opacity-50 ${
                isStaff && visibility === 'INTERNAL'
                  ? 'bg-amber-600 hover:bg-amber-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {submitting
                  ? 'Posting...'
                  : isStaff && visibility === 'INTERNAL'
                  ? 'Add Internal Note'
                  : 'Post Comment'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
