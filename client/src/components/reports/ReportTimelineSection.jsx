import React from 'react';
import {
  History,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Building,
  UserCheck,
  MessageSquare,
  Camera,
  Lock,
  Loader2,
  RefreshCw
} from 'lucide-react';

const EVENT_LABELS = {
  REPORT_CREATED: 'Complaint Created',
  REPORT_SUBMITTED: 'Complaint Submitted',
  STATUS_CHANGED: 'Status Updated',
  REPORT_VERIFIED: 'Complaint Verified',
  REPORT_REJECTED: 'Complaint Rejected',
  DEPARTMENT_ASSIGNED: 'Department Assigned',
  STAFF_ASSIGNED: 'Staff Assigned',
  WORK_STARTED: 'Work Started',
  EVIDENCE_UPLOADED: 'Resolution Evidence Uploaded',
  EVIDENCE_DELETED: 'Evidence Removed',
  REPORT_RESOLVED: 'Complaint Resolved',
  PUBLIC_COMMENT_ADDED: 'Public Comment Added',
  INTERNAL_NOTE_ADDED: 'Internal Note Added',
  SLA_ASSIGNED: 'SLA Assigned',
  SLA_MARKED_AT_RISK: 'SLA At Risk',
  SLA_BREACHED: 'SLA Breached',
  SLA_ESCALATED: 'SLA Escalated',
  SLA_RESOLVED: 'SLA Outcome Recorded',
  ESCALATION_ACKNOWLEDGED: 'Escalation Acknowledged'
};

function getEventBadge(eventType) {
  switch (eventType) {
    case 'REPORT_RESOLVED':
    case 'REPORT_VERIFIED':
    case 'SLA_RESOLVED':
      return {
        icon: CheckCircle2,
        className: 'bg-emerald-50 text-emerald-600 border-emerald-200'
      };
    case 'REPORT_REJECTED':
    case 'SLA_BREACHED':
    case 'SLA_ESCALATED':
      return {
        icon: AlertTriangle,
        className: 'bg-rose-50 text-rose-600 border-rose-200'
      };
    case 'DEPARTMENT_ASSIGNED':
      return {
        icon: Building,
        className: 'bg-indigo-50 text-indigo-600 border-indigo-200'
      };
    case 'STAFF_ASSIGNED':
      return {
        icon: UserCheck,
        className: 'bg-sky-50 text-sky-600 border-sky-200'
      };
    case 'EVIDENCE_UPLOADED':
    case 'EVIDENCE_DELETED':
      return {
        icon: Camera,
        className: 'bg-purple-50 text-purple-600 border-purple-200'
      };
    case 'PUBLIC_COMMENT_ADDED':
    case 'INTERNAL_NOTE_ADDED':
      return {
        icon: MessageSquare,
        className: 'bg-teal-50 text-teal-600 border-teal-200'
      };
    default:
      return {
        icon: Clock,
        className: 'bg-slate-100 text-slate-600 border-slate-200'
      };
  }
}

function formatTransitionValue(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'object') {
    if (typeof val.resolvedWithinSla === 'boolean') {
      return val.resolvedWithinSla ? 'Met SLA' : 'Missed SLA';
    }
    if (val.targetHours) {
      return `${val.targetHours}h target`;
    }
    return null;
  }
  return String(val).replace(/_/g, ' ');
}

export default function ReportTimelineSection({
  timeline,
  loading,
  error,
  onRetry,
  isAdmin = false
}) {
  return (
    <section
      aria-labelledby="complaint-timeline-heading"
      className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
    >
      <div className="p-6 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5">
          <History className="w-5 h-5 text-emerald-600" />
          <div>
            <h2 id="complaint-timeline-heading" className="text-base font-bold text-slate-900">
              Complaint Activity Timeline
            </h2>
            <p className="text-xs text-slate-500">
              Chronological audit trail of status updates, assignments, comments, and SLA milestones.
            </p>
          </div>
        </div>
        <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
          {timeline.length} {timeline.length === 1 ? 'event' : 'events'}
        </span>
      </div>

      <div className="p-6">
        {loading ? (
          <div className="py-8 flex items-center justify-center space-x-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
            <span>Loading activity timeline...</span>
          </div>
        ) : error ? (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-rose-200 rounded font-medium hover:bg-rose-100"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : timeline.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400">
            No activity events recorded for this complaint yet.
          </p>
        ) : (
          <ol className="relative border-l border-slate-200 ml-3 space-y-5">
            {timeline.map((entry) => {
              const badge = getEventBadge(entry.eventType);
              const Icon = badge.icon;
              const prevText = formatTransitionValue(entry.previousValue);
              const nextText = formatTransitionValue(entry.newValue);
              const label = EVENT_LABELS[entry.eventType] || entry.eventType.replace(/_/g, ' ');

              return (
                <li key={entry._id} className="ml-6 relative">
                  <span
                    className={`absolute -left-9 top-0.5 flex h-6 w-6 items-center justify-center rounded-full border ${badge.className}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>

                  <div className="bg-slate-50/70 border border-slate-100 rounded-lg p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">{label}</span>
                        {isAdmin && entry.visibility === 'INTERNAL' && (
                          <span className="inline-flex items-center space-x-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                            <Lock className="w-3 h-3" />
                            <span>Internal</span>
                          </span>
                        )}
                      </div>
                      <time className="text-[11px] text-slate-400">
                        {new Date(entry.createdAt).toLocaleString()}
                      </time>
                    </div>

                    <p className="mt-1 text-xs text-slate-700">{entry.description}</p>

                    {(prevText || nextText) && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        {prevText && (
                          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-500">
                            {prevText}
                          </span>
                        )}
                        {prevText && nextText && <span className="text-slate-400">&rarr;</span>}
                        {nextText && (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
                            {nextText}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="mt-2 text-[11px] text-slate-500">
                      Actor: <span className="font-medium text-slate-700">{entry.actorName}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
