import React from 'react';

const STATUS_COLORS = {
  SUBMITTED: '#64748b',
  UNDER_REVIEW: '#f59e0b',
  VERIFIED: '#0284c7',
  ASSIGNED: '#4f46e5',
  IN_PROGRESS: '#9333ea',
  RESOLVED: '#10b981',
  REJECTED: '#f43f5e'
};

export function StatusDonutChart({ data = [] }) {
  const total = data.reduce((sum, item) => sum + (item.count || 0), 0);

  if (total === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-400">
        No status distribution data available for the selected filters.
      </div>
    );
  }

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let offsetAccumulator = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative flex-shrink-0">
        <svg
          width="156"
          height="156"
          viewBox="0 0 156 156"
          role="img"
          aria-label="Complaint status donut chart"
        >
          <circle
            cx="78"
            cy="78"
            r={radius}
            fill="transparent"
            stroke="#f1f5f9"
            strokeWidth="22"
          />
          {data
            .filter((item) => item.count > 0)
            .map((item) => {
              const fraction = item.count / total;
              const dash = fraction * circumference;
              const gap = circumference - dash;
              const strokeDashoffset = -offsetAccumulator;
              offsetAccumulator += dash;

              return (
                <circle
                  key={item.status}
                  cx="78"
                  cy="78"
                  r={radius}
                  fill="transparent"
                  stroke={STATUS_COLORS[item.status] || '#64748b'}
                  strokeWidth="22"
                  strokeDasharray={`${dash} ${gap}`}
                  strokeDashoffset={strokeDashoffset}
                  transform="rotate(-90 78 78)"
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-xl font-bold text-slate-900">{total}</span>
          <span className="text-[11px] text-slate-500">Total</span>
        </div>
      </div>

      <ul className="flex-1 w-full space-y-2">
        {data.map((item) => {
          const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
          return (
            <li key={item.status} className="flex items-center justify-between text-xs">
              <div className="flex items-center space-x-2">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block flex-shrink-0"
                  style={{ backgroundColor: STATUS_COLORS[item.status] || '#64748b' }}
                />
                <span className="text-slate-700 font-medium">{item.label}</span>
              </div>
              <span className="text-slate-600 font-semibold">
                {item.count} <span className="text-slate-400 font-normal">({pct}%)</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function HorizontalBarChart({
  items = [],
  labelKey = 'label',
  valueKey = 'count',
  barColor = 'bg-emerald-500',
  emptyText = 'No distribution data available.'
}) {
  const maxVal = Math.max(...items.map((i) => Number(i[valueKey]) || 0), 0);

  if (items.length === 0 || maxVal === 0) {
    return <div className="py-8 text-center text-xs text-slate-400">{emptyText}</div>;
  }

  return (
    <div className="space-y-3">
      {items.map((item, idx) => {
        const val = Number(item[valueKey]) || 0;
        const pct = maxVal > 0 ? Math.round((val / maxVal) * 100) : 0;
        return (
          <div key={item[labelKey] || idx} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 truncate pr-2">{item[labelKey]}</span>
              <span className="font-semibold text-slate-900 flex-shrink-0">{val}</span>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${barColor}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function OpenVsResolvedChart({ open = 0, resolved = 0, rejected = 0 }) {
  const total = open + resolved + rejected;
  if (total === 0) {
    return (
      <div className="py-8 text-center text-xs text-slate-400">
        No complaints available to compare open versus resolved volumes.
      </div>
    );
  }

  const openPct = Math.round((open / total) * 100);
  const resolvedPct = Math.round((resolved / total) * 100);
  const rejectedPct = Math.max(0, 100 - openPct - resolvedPct);

  return (
    <div className="space-y-4">
      <div className="w-full h-5 rounded-full overflow-hidden flex bg-slate-100">
        {open > 0 && (
          <div
            className="bg-amber-500 h-full"
            style={{ width: `${openPct}%` }}
            title={`Open: ${open}`}
          />
        )}
        {resolved > 0 && (
          <div
            className="bg-emerald-500 h-full"
            style={{ width: `${resolvedPct}%` }}
            title={`Resolved: ${resolved}`}
          />
        )}
        {rejected > 0 && (
          <div
            className="bg-rose-500 h-full"
            style={{ width: `${rejectedPct}%` }}
            title={`Rejected: ${rejected}`}
          />
        )}
      </div>

      <div className="grid grid-cols-3 gap-3 text-center text-xs">
        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
          <div className="font-semibold text-amber-800">Open</div>
          <div className="mt-1 text-lg font-bold text-amber-900">{open}</div>
        </div>
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
          <div className="font-semibold text-emerald-800">Resolved</div>
          <div className="mt-1 text-lg font-bold text-emerald-900">{resolved}</div>
        </div>
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200">
          <div className="font-semibold text-rose-800">Rejected</div>
          <div className="mt-1 text-lg font-bold text-rose-900">{rejected}</div>
        </div>
      </div>
    </div>
  );
}

export function MonthlyTrendChart({ trends = [] }) {
  if (trends.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-400">
        No monthly trend records found for the selected date range.
      </div>
    );
  }

  const maxVal = Math.max(
    ...trends.map((t) => Math.max(t.submitted || 0, t.resolved || 0)),
    1
  );

  const width = Math.max(460, trends.length * 74);
  const height = 210;
  const padLeft = 36;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xFor = (idx) =>
    trends.length === 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (trends.length - 1)) * plotW;

  const yFor = (val) => padTop + plotH - (val / maxVal) * plotH;

  const subPoints = trends.map((t, i) => `${xFor(i)},${yFor(t.submitted)}`).join(' ');
  const resPoints = trends.map((t, i) => `${xFor(i)},${yFor(t.resolved)}`).join(' ');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <span className="inline-flex items-center space-x-1.5 font-medium text-slate-700">
          <span className="w-3 h-1.5 rounded bg-indigo-600 inline-block" />
          <span>Submitted</span>
        </span>
        <span className="inline-flex items-center space-x-1.5 font-medium text-slate-700">
          <span className="w-3 h-1.5 rounded bg-emerald-600 inline-block" />
          <span>Resolved</span>
        </span>
      </div>

      <div className="overflow-x-auto">
        <svg
          width="100%"
          viewBox={`0 0 ${width} ${height}`}
          className="min-w-[420px]"
          role="img"
          aria-label="Monthly complaint trends chart"
        >
          {/* Baseline gridlines */}
          {[0, 0.5, 1].map((ratio) => {
            const y = padTop + plotH - ratio * plotH;
            const tick = Math.round(ratio * maxVal);
            return (
              <g key={ratio}>
                <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                  {tick}
                </text>
              </g>
            );
          })}

          {trends.length > 1 && (
            <>
              <polyline fill="none" stroke="#4f46e5" strokeWidth="2.5" points={subPoints} />
              <polyline fill="none" stroke="#10b981" strokeWidth="2.5" points={resPoints} />
            </>
          )}

          {trends.map((t, idx) => {
            const x = xFor(idx);
            const ySub = yFor(t.submitted);
            const yRes = yFor(t.resolved);
            return (
              <g key={t.month}>
                <circle cx={x} cy={ySub} r="4" fill="#4f46e5" />
                <circle cx={x} cy={yRes} r="4" fill="#10b981" />
                <text x={x} y={height - 14} textAnchor="middle" fontSize="10" fill="#475569">
                  {t.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
