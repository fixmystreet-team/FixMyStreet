import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { slaApi } from '../../services/api';
import { getSlaStatusMeta, getPriorityMeta, formatDeadlineRemaining } from '../../utils/slaMeta';
import {
  Clock,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  Play,
  Settings,
  History,
  CheckCheck,
  Loader2,
  AlertCircle,
  RefreshCw
} from 'lucide-react';

export default function SlaManagementPanel({ onSlaChanged }) {
  const [config, setConfig] = useState(null);
  const [overdueReports, setOverdueReports] = useState([]);
  const [historyLogs, setHistoryLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState({ type: '', text: '' });

  // Config editor form
  const [categoryTargets, setCategoryTargets] = useState({});
  const [priorityMultipliers, setPriorityMultipliers] = useState({});
  const [atRiskThresholdPercent, setAtRiskThresholdPercent] = useState(25);
  const [schedulerIntervalMinutes, setSchedulerIntervalMinutes] = useState(5);
  const [savingConfig, setSavingConfig] = useState(false);

  // Bulk SLA recalculation modal
  const [showRecalcModal, setShowRecalcModal] = useState(false);
  const [recalcReason, setRecalcReason] = useState('');
  const [recalculating, setRecalculating] = useState(false);
  const [recalcSummary, setRecalcSummary] = useState(null);

  // Escalation acknowledgement modal
  const [ackTarget, setAckTarget] = useState(null);
  const [ackNote, setAckNote] = useState('');
  const [submittingAck, setSubmittingAck] = useState(false);
  const [runningEscalation, setRunningEscalation] = useState(false);

  const loadSlaWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [configRes, overdueRes, historyRes] = await Promise.all([
        slaApi.getConfig(),
        slaApi.listReports({ overdueOnly: 'true', limit: 25 }),
        slaApi.getGlobalHistory({ limit: 20 })
      ]);

      const cfg = configRes.data.data.config;
      setConfig(cfg);
      setCategoryTargets({ ...(cfg.categoryTargets || {}) });
      setPriorityMultipliers({ ...(cfg.priorityMultipliers || {}) });
      setAtRiskThresholdPercent(cfg.atRiskThresholdPercent ?? 25);
      setSchedulerIntervalMinutes(cfg.schedulerIntervalMinutes ?? 5);
      setOverdueReports(overdueRes.data.data.reports || []);
      setHistoryLogs(historyRes.data.data.logs || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load SLA & Escalation workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSlaWorkspace();
  }, [loadSlaWorkspace]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    setActionMessage({ type: '', text: '' });

    try {
      const payload = {
        categoryTargets: Object.fromEntries(
          Object.entries(categoryTargets).map(([k, v]) => [k, Number(v)])
        ),
        priorityMultipliers: Object.fromEntries(
          Object.entries(priorityMultipliers).map(([k, v]) => [k, Number(v)])
        ),
        atRiskThresholdPercent: Number(atRiskThresholdPercent),
        schedulerIntervalMinutes: Number(schedulerIntervalMinutes)
      };

      const res = await slaApi.updateConfig(payload);
      setConfig(res.data.data.config);
      setActionMessage({
        type: 'success',
        text: 'SLA configuration saved. Existing active complaints keep their previous deadlines unless you run "Recalculate Existing SLAs".'
      });
      await loadSlaWorkspace();
      if (onSlaChanged) onSlaChanged();
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err.response?.data?.message || 'Failed to update SLA configuration.'
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunEscalation = async () => {
    setRunningEscalation(true);
    setActionMessage({ type: '', text: '' });
    try {
      const res = await slaApi.runEscalation();
      const s = res.data.data.summary;
      setActionMessage({
        type: 'success',
        text: `SLA evaluation completed: ${s.evaluated} evaluated, ${s.markedAtRisk} marked at-risk, ${s.breached} breached, ${s.escalated} escalated.`
      });
      await loadSlaWorkspace();
      if (onSlaChanged) onSlaChanged();
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err.response?.data?.message || 'Failed to execute escalation cycle.'
      });
    } finally {
      setRunningEscalation(false);
    }
  };

  const handleAckSubmit = async (e) => {
    e.preventDefault();
    if (!ackTarget) return;
    setSubmittingAck(true);
    setActionMessage({ type: '', text: '' });
    try {
      await slaApi.acknowledgeEscalation(ackTarget._id, {
        note: ackNote.trim() || 'Escalation acknowledged by administrator'
      });
      setAckTarget(null);
      setAckNote('');
      setActionMessage({ type: 'success', text: 'Escalation acknowledged and logged.' });
      await loadSlaWorkspace();
      if (onSlaChanged) onSlaChanged();
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err.response?.data?.message || 'Failed to acknowledge escalation.'
      });
    } finally {
      setSubmittingAck(false);
    }
  };

  const handleConfirmRecalculate = async (e) => {
    e.preventDefault();
    if (recalculating) return;
    setRecalculating(true);
    setActionMessage({ type: '', text: '' });
    setRecalcSummary(null);

    try {
      const payload = recalcReason.trim() ? { reason: recalcReason.trim() } : {};
      const res = await slaApi.recalculate(payload);
      const summary = res.data.data.summary;
      setRecalcSummary(summary);
      setShowRecalcModal(false);
      setRecalcReason('');
      setActionMessage({
        type: 'success',
        text: `SLA recalculation complete: ${summary.updatedCount} updated, ${summary.backfilledCount} legacy backfilled, ${summary.skippedCount} skipped, ${summary.failedCount} failed.`
      });
      await loadSlaWorkspace();
      if (onSlaChanged) onSlaChanged();
    } catch (err) {
      setShowRecalcModal(false);
      setActionMessage({
        type: 'error',
        text: err.response?.data?.message || 'Failed to recalculate existing SLAs.'
      });
    } finally {
      setRecalculating(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-slate-500 text-sm flex items-center justify-center space-x-2">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
        <span>Loading SLA configuration and escalation data...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 text-red-700 text-xs rounded-lg flex items-center space-x-2 border border-red-200">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {actionMessage.text && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center space-x-2 border ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{actionMessage.text}</span>
        </div>
      )}

      {/* Overdue & Escalated Complaints Inspector */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center space-x-2">
              <ShieldAlert className="w-4 h-4 text-rose-600" />
              <span>Overdue & Escalated Complaints ({overdueReports.length})</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Unresolved complaints past their SLA deadline requiring immediate triage or acknowledgement.
            </p>
          </div>
          <button
            type="button"
            disabled={runningEscalation}
            onClick={handleRunEscalation}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50 self-start sm:self-auto"
          >
            {runningEscalation ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{runningEscalation ? 'Evaluating...' : 'Run SLA Check Now'}</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Complaint</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">SLA Status</th>
                <th className="py-3 px-4">Escalation</th>
                <th className="py-3 px-4">Overdue Info</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overdueReports.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-8 text-center text-slate-400">
                    No overdue complaints currently breached.
                  </td>
                </tr>
              ) : (
                overdueReports.map((r) => {
                  const slaMeta = getSlaStatusMeta(r.sla?.status, r.sla?.deadlineAt);
                  const prioMeta = getPriorityMeta(r.priority);
                  const level = r.sla?.escalationLevel || 0;
                  return (
                    <tr key={r._id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <Link
                          to={`/reports/${r._id}`}
                          className="font-semibold text-slate-900 hover:text-emerald-600"
                        >
                          {r.title}
                        </Link>
                        <div className="text-[11px] text-slate-500">
                          {r.category} &bull; {r.status}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded border font-semibold ${prioMeta.badgeClass}`}>
                          {prioMeta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-full border font-semibold ${slaMeta.badgeClass}`}>
                          {slaMeta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {level > 0 ? (
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                            Level {level}
                          </span>
                        ) : (
                          <span className="text-slate-400">Pending Escalation</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        <div>{formatDeadlineRemaining(r.sla?.deadlineAt, r.sla?.status)}</div>
                        {r.sla?.escalationAcknowledgedAt && (
                          <div className="text-[11px] text-emerald-700 font-medium">
                            Ack&apos;d {new Date(r.sla.escalationAcknowledgedAt).toLocaleDateString()}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {level > 0 && !r.sla?.escalationAcknowledgedAt ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAckTarget(r);
                              setAckNote('');
                            }}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold"
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                            <span>Acknowledge</span>
                          </button>
                        ) : (
                          <Link
                            to={`/reports/${r._id}`}
                            className="text-slate-500 hover:text-emerald-600 font-medium"
                          >
                            Inspect
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Two-Column Lower Grid: SLA Policy Config + Escalation Audit History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* SLA Policy Configuration */}
        {config && (
          <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
            <div className="pb-3 border-b border-slate-100 flex items-center space-x-2">
              <Settings className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">SLA Policy Configuration</h3>
            </div>

            <form onSubmit={handleSaveConfig} className="mt-4 space-y-4">
              <div>
                <h4 className="text-xs font-semibold text-slate-700 mb-2">
                  Category Base Resolution Targets (Hours)
                </h4>
                <div className="grid grid-cols-2 gap-2.5">
                  {Object.entries(categoryTargets).map(([cat, hours]) => (
                    <label key={cat} className="text-xs text-slate-600">
                      <span className="block font-medium mb-1">{cat.replace('_', ' ')}</span>
                      <input
                        type="number"
                        min={1}
                        max={720}
                        aria-label={`Target hours for ${cat}`}
                        value={hours}
                        onChange={(e) =>
                          setCategoryTargets((prev) => ({ ...prev, [cat]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700 mb-2">
                  Priority Multipliers
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {Object.entries(priorityMultipliers).map(([prio, mult]) => (
                    <label key={prio} className="text-xs text-slate-600">
                      <span className="block font-medium mb-1">{prio}</span>
                      <input
                        type="number"
                        step="0.05"
                        min={0.1}
                        max={5}
                        aria-label={`Multiplier for ${prio}`}
                        value={mult}
                        onChange={(e) =>
                          setPriorityMultipliers((prev) => ({ ...prev, [prio]: e.target.value }))
                        }
                        className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    At-Risk Threshold (% Remaining Window)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={80}
                    aria-label="At-risk threshold percent"
                    value={atRiskThresholdPercent}
                    onChange={(e) => setAtRiskThresholdPercent(e.target.value)}
                    className="w-32 px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Scheduler Interval (Minutes)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    aria-label="Scheduler interval minutes"
                    value={schedulerIntervalMinutes}
                    onChange={(e) => setSchedulerIntervalMinutes(e.target.value)}
                    className="w-32 px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={savingConfig || recalculating}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
                >
                  {savingConfig ? 'Saving Policy...' : 'Save SLA Policy'}
                </button>
                <button
                  type="button"
                  disabled={recalculating || savingConfig}
                  onClick={() => setShowRecalcModal(true)}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
                >
                  {recalculating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>{recalculating ? 'Recalculating...' : 'Recalculate Existing SLAs'}</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-500">
                Saving SLA configuration affects new complaints immediately. Use &ldquo;Recalculate Existing SLAs&rdquo; to apply updated targets to active or legacy complaints.
              </p>

              {recalcSummary && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <span className="text-slate-500 block">Reports updated</span>
                    <strong className="text-slate-900">{recalcSummary.updatedCount}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Legacy backfilled</span>
                    <strong className="text-indigo-700">{recalcSummary.backfilledCount}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Reports skipped</span>
                    <strong className="text-slate-700">{recalcSummary.skippedCount}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Reports failed</span>
                    <strong className={recalcSummary.failedCount > 0 ? 'text-rose-700' : 'text-slate-700'}>
                      {recalcSummary.failedCount}
                    </strong>
                  </div>
                </div>
              )}
            </form>
          </section>
        )}

        {/* Escalation & SLA Audit History */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
          <div className="pb-3 border-b border-slate-100 flex items-center space-x-2">
            <History className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">SLA & Escalation Audit Log</h3>
          </div>

          <div className="mt-4 space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
            {historyLogs.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                No SLA or escalation events recorded yet.
              </p>
            ) : (
              historyLogs.map((log) => (
                <div
                  key={log._id}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">{log.eventType}</span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {log.report && (
                    <div className="mt-1 font-medium text-emerald-700">
                      {log.report.title}
                    </div>
                  )}
                  {log.note && <p className="mt-1 text-slate-600">{log.note}</p>}
                  <div className="mt-1 text-[11px] text-slate-400">
                    Actor: {log.actor?.name || log.actorType}
                    {log.escalationLevel ? ` • Escalation Level ${log.escalationLevel}` : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Recalculate Existing SLAs Confirmation Modal */}
      {showRecalcModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">Confirm SLA Recalculation</h3>
            <div className="mt-2 space-y-2 text-xs text-slate-600">
              <p>
                All eligible active complaints (including legacy complaints missing deadlines) will receive revised SLA deadlines calculated from their <strong>original submission dates</strong> using the current policy.
              </p>
              <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                Already overdue complaints may immediately become <strong>BREACHED</strong>. Resolved and rejected complaints will remain unchanged, and original SLA history will be preserved.
              </p>
            </div>
            <form onSubmit={handleConfirmRecalculate} className="mt-4 space-y-4">
              <div>
                <label htmlFor="recalc-reason-input" className="block text-xs font-semibold text-slate-700 mb-1">
                  Reason / Policy Note (Optional)
                </label>
                <input
                  id="recalc-reason-input"
                  type="text"
                  maxLength={300}
                  value={recalcReason}
                  onChange={(e) => setRecalcReason(e.target.value)}
                  placeholder="e.g. Q4 municipal SLA target revision"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                />
              </div>
              <div className="flex justify-end space-x-2">
                <button
                  type="button"
                  disabled={recalculating}
                  onClick={() => setShowRecalcModal(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recalculating}
                  className="inline-flex items-center space-x-1.5 px-4 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded disabled:opacity-50"
                >
                  {recalculating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{recalculating ? 'Recalculating...' : 'Confirm Recalculation'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Acknowledge Escalation Modal */}
      {ackTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">Acknowledge SLA Escalation</h3>
            <p className="text-xs text-slate-500 mt-1">
              Report: <span className="font-semibold text-slate-800">{ackTarget.title}</span> (Level{' '}
              {ackTarget.sla?.escalationLevel})
            </p>
            <form onSubmit={handleAckSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Acknowledgement / Action Note
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={ackNote}
                  onChange={(e) => setAckNote(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  placeholder="Describe immediate action taken to resolve the SLA breach..."
                />
              </div>
              <div className="flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setAckTarget(null)}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAck}
                  className="px-4 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded disabled:opacity-50"
                >
                  {submittingAck ? 'Saving...' : 'Confirm Acknowledgement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
