export const CATEGORY_META = {
  POTHOLE: {
    label: 'Pothole',
    color: '#d97706', // amber-600
    bgClass: 'bg-amber-100 text-amber-800 border-amber-300',
    glyph: '!'
  },
  GARBAGE: {
    label: 'Garbage',
    color: '#059669', // emerald-600
    bgClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    glyph: 'G'
  },
  STREETLIGHT: {
    label: 'Streetlight',
    color: '#ca8a04', // yellow-600
    bgClass: 'bg-yellow-100 text-yellow-800 border-yellow-300',
    glyph: 'L'
  },
  WATER_LEAKAGE: {
    label: 'Water Leakage',
    color: '#2563eb', // blue-600
    bgClass: 'bg-blue-100 text-blue-800 border-blue-300',
    glyph: 'W'
  },
  INFRASTRUCTURE_OTHER: {
    label: 'Infrastructure',
    color: '#475569', // slate-600
    bgClass: 'bg-slate-100 text-slate-800 border-slate-300',
    glyph: 'I'
  }
};

export const STATUS_META = {
  SUBMITTED: {
    label: 'Submitted',
    ringColor: '#64748b', // slate-500
    ringStyle: 'solid',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300'
  },
  UNDER_REVIEW: {
    label: 'Under Review',
    ringColor: '#f59e0b', // amber-500
    ringStyle: 'solid',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200'
  },
  VERIFIED: {
    label: 'Verified',
    ringColor: '#0284c7', // sky-600
    ringStyle: 'solid',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200'
  },
  ASSIGNED: {
    label: 'Assigned',
    ringColor: '#4f46e5', // indigo-600
    ringStyle: 'solid',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200'
  },
  IN_PROGRESS: {
    label: 'In Progress',
    ringColor: '#9333ea', // purple-600
    ringStyle: 'dotted',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200'
  },
  RESOLVED: {
    label: 'Resolved',
    ringColor: '#16a34a', // green-600
    ringStyle: 'double',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  },
  REJECTED: {
    label: 'Rejected',
    ringColor: '#e11d48', // rose-600
    ringStyle: 'dashed',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
  }
};

export function hasValidCoordinates(report) {
  const lat = report?.location?.latitude;
  const lng = report?.location?.longitude;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getCategoryMeta(category) {
  return CATEGORY_META[category] || CATEGORY_META.INFRASTRUCTURE_OTHER;
}

export function getStatusMeta(status) {
  return STATUS_META[status] || STATUS_META.SUBMITTED;
}

export function createMarkerHtml(report) {
  const cat = getCategoryMeta(report?.category);
  const st = getStatusMeta(report?.status);
  return `
    <div
      style="
        width: 34px;
        height: 34px;
        border-radius: 9999px;
        background-color: ${cat.color};
        border: 4px ${st.ringStyle} ${st.ringColor};
        box-shadow: 0 2px 6px rgba(15, 23, 42, 0.35);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #ffffff;
        font-weight: 800;
        font-size: 12px;
        font-family: Inter, system-ui, sans-serif;
      "
      title="${escapeHtml(report?.title)} (${escapeHtml(cat.label)} - ${escapeHtml(st.label)})"
    >
      ${escapeHtml(cat.glyph)}
    </div>
  `;
}

export function buildReportPopupHtml(report) {
  const cat = getCategoryMeta(report?.category);
  const st = getStatusMeta(report?.status);
  const formattedDate = report?.createdAt
    ? new Date(report.createdAt).toLocaleDateString()
    : 'Unknown date';
  const address = report?.location?.address || 'Address unavailable';

  return `
    <div style="min-width: 220px; max-width: 270px; font-family: Inter, system-ui, sans-serif;">
      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:6px;">
        <span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; background:${cat.color}; color:#fff;">
          ${escapeHtml(cat.label)}
        </span>
        <span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:999px; border:1px solid ${st.ringColor}; color:${st.ringColor}; background:#f8fafc;">
          ${escapeHtml(st.label)}
        </span>
      </div>
      <div style="font-size:13px; font-weight:700; color:#0f172a; margin-bottom:4px; line-height:1.3;">
        ${escapeHtml(report?.title || 'Untitled Report')}
      </div>
      <div style="font-size:11px; color:#475569; margin-bottom:3px;">
        <strong>Location:</strong> ${escapeHtml(address)}
      </div>
      <div style="font-size:11px; color:#64748b; margin-bottom:10px;">
        <strong>Reported:</strong> ${escapeHtml(formattedDate)}
      </div>
      <a
        href="/reports/${escapeHtml(report?._id)}"
        data-report-link="${escapeHtml(report?._id)}"
        style="display:inline-block; width:100%; text-align:center; background:#059669; color:#ffffff; text-decoration:none; font-size:11px; font-weight:600; padding:6px 10px; border-radius:6px;"
      >
        View Complete Details &rarr;
      </a>
    </div>
  `;
}

export function computeHotspots(reports = [], limit = 4) {
  const counts = {};
  for (const r of reports) {
    if (!hasValidCoordinates(r)) continue;
    const rawAddr = r.location?.address || 'Unknown Area';
    const areaKey = rawAddr.split(',').slice(-1)[0].trim() || rawAddr;
    if (!counts[areaKey]) {
      counts[areaKey] = {
        area: areaKey,
        count: 0,
        latitude: r.location.latitude,
        longitude: r.location.longitude
      };
    }
    counts[areaKey].count += 1;
  }
  return Object.values(counts)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}
