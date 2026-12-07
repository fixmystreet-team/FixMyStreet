import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import {
  CATEGORY_META,
  STATUS_META,
  hasValidCoordinates,
  createMarkerHtml,
  buildReportPopupHtml,
  computeHotspots
} from '../../utils/mapConfig';
import {
  Search,
  RotateCcw,
  MapPin,
  AlertCircle,
  Loader2,
  Maximize2,
  Flame,
  Info
} from 'lucide-react';

const DEFAULT_CENTER = [23.2156, 72.6369];
const DEFAULT_ZOOM = 12;

export default function ComplaintMap({
  reports = [],
  meta = {
    totalWithCoordinates: 0,
    returnedCount: 0,
    limit: 200,
    truncated: false,
    missingCoordinatesCount: 0
  },
  loading = false,
  error = '',
  onRetry,
  isAdmin = false,
  filters = { search: '', category: '', status: '', startDate: '', endDate: '' },
  onFilterChange,
  onResetFilters
}) {
  const navigate = useNavigate();
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const clusterGroupRef = useRef(null);
  const [selectedReport, setSelectedReport] = useState(null);

  const validReports = reports.filter(hasValidCoordinates);
  const hotspots = isAdmin ? computeHotspots(validReports, 4) : [];
  const isTruncated = Boolean(
    meta?.truncated ||
      (typeof meta?.totalWithCoordinates === 'number' &&
        meta.totalWithCoordinates > validReports.length)
  );
  const hasActiveFilters = Boolean(
    filters.search || filters.category || filters.status || filters.startDate || filters.endDate
  );

  // Initialize Leaflet map instance once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    const clusterGroup =
      typeof MarkerClusterGroup === 'function'
        ? new MarkerClusterGroup({
            chunkedLoading: true,
            maxClusterRadius: 48,
            spiderfyOnMaxZoom: true,
            showCoverageOnHover: false,
            zoomToBoundsOnClick: true
          })
        : L.layerGroup();

    map.addLayer(clusterGroup);

    mapInstanceRef.current = map;
    clusterGroupRef.current = clusterGroup;

    // Delegate popup detail link clicks to React Router navigation
    const container = mapContainerRef.current;
    const handlePopupLinkClick = (event) => {
      const target = event.target?.closest?.('[data-report-link]');
      if (target) {
        event.preventDefault();
        const reportId = target.getAttribute('data-report-link');
        if (reportId) {
          navigate(`/reports/${reportId}`);
        }
      }
    };
    container.addEventListener('click', handlePopupLinkClick);

    return () => {
      container.removeEventListener('click', handlePopupLinkClick);
      map.remove();
      mapInstanceRef.current = null;
      clusterGroupRef.current = null;
    };
  }, [navigate]);

  // Synchronize markers whenever validReports changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    const clusterGroup = clusterGroupRef.current;
    if (!map || !clusterGroup) return;

    clusterGroup.clearLayers();

    if (validReports.length === 0) {
      return;
    }

    const bounds = [];

    validReports.forEach((report) => {
      const { latitude, longitude } = report.location;
      bounds.push([latitude, longitude]);

      const icon = L.divIcon({
        html: createMarkerHtml(report),
        className: 'fixmystreet-marker-icon',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        popupAnchor: [0, -14]
      });

      const marker = L.marker([latitude, longitude], { icon });
      marker.bindPopup(buildReportPopupHtml(report), { maxWidth: 280 });
      marker.on('click', () => {
        setSelectedReport(report);
      });

      clusterGroup.addLayer(marker);
    });

    if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
    }
  }, [reports]);

  const handleFitBounds = () => {
    const map = mapInstanceRef.current;
    if (!map || validReports.length === 0) return;

    const bounds = validReports.map((r) => [r.location.latitude, r.location.longitude]);
    if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
    }
  };

  const handleFocusHotspot = (hotspot) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.setView([hotspot.latitude, hotspot.longitude], 15);
  };

  return (
    <div className="space-y-4">
      {/* Combined Filters Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Search by Title or ID */}
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search complaints by title or ID"
              value={filters.search}
              onChange={(e) => onFilterChange('search', e.target.value)}
              placeholder="Search by complaint title or ID..."
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Category Filter */}
          <div>
            <select
              aria-label="Filter by complaint category"
              value={filters.category}
              onChange={(e) => onFilterChange('category', e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">All Categories</option>
              {Object.entries(CATEGORY_META).map(([key, item]) => (
                <option key={key} value={key}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              aria-label="Filter by complaint status"
              value={filters.status}
              onChange={(e) => onFilterChange('status', e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">All Statuses</option>
              {Object.entries(STATUS_META).map(([key, item]) => (
                <option key={key} value={key}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          {/* Reset & Fit Controls */}
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onResetFilters}
              disabled={!hasActiveFilters}
              className="flex-1 inline-flex items-center justify-center space-x-1.5 px-3 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={handleFitBounds}
              disabled={validReports.length === 0}
              title="Zoom to fit all markers"
              className="inline-flex items-center justify-center p-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Date Range & Summary Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center space-x-1.5 text-slate-600">
              <span className="font-medium">From:</span>
              <input
                type="date"
                aria-label="Filter from date"
                value={filters.startDate}
                onChange={(e) => onFilterChange('startDate', e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-center space-x-1.5 text-slate-600">
              <span className="font-medium">To:</span>
              <input
                type="date"
                aria-label="Filter to date"
                value={filters.endDate}
                onChange={(e) => onFilterChange('endDate', e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="inline-flex items-center space-x-1 font-semibold text-emerald-700">
              <MapPin className="w-3.5 h-3.5" />
              <span>
                {isTruncated
                  ? `Showing ${validReports.length} of ${meta.totalWithCoordinates} mapped complaints (results limited — refine filters to view all)`
                  : `${validReports.length} mapped complaints`}
              </span>
            </span>
            {meta.missingCoordinatesCount > 0 && (
              <span className="inline-flex items-center space-x-1 text-slate-500">
                <Info className="w-3.5 h-3.5" />
                <span>{meta.missingCoordinatesCount} without valid GPS coordinates hidden</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Admin Hotspots Bar */}
      {isAdmin && hotspots.length > 0 && (
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-800 mb-2">
            <Flame className="w-4 h-4 text-amber-500" />
            <span>Complaint Hotspots (Click to focus)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {hotspots.map((spot) => (
              <button
                key={spot.area}
                type="button"
                onClick={() => handleFocusHotspot(spot)}
                className="inline-flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs transition"
              >
                <span className="font-medium text-slate-800">{spot.area}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                  {spot.count}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1.5 bg-white border border-red-300 rounded-lg text-xs font-semibold hover:bg-red-100 transition self-start sm:self-auto"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Map Viewport & States */}
      <div className="relative bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          ref={mapContainerRef}
          data-testid="complaint-map-canvas"
          className="w-full h-[380px] sm:h-[480px] lg:h-[540px] z-0"
        />

        {/* Loading Overlay */}
        {loading && (
          <div
            data-testid="map-loading-state"
            className="absolute inset-0 bg-white/80 backdrop-blur-[1px] z-[500] flex flex-col items-center justify-center space-y-2 text-slate-600"
          >
            <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
            <span className="text-sm font-medium">Loading map complaints...</span>
          </div>
        )}

        {/* Empty State Overlay */}
        {!loading && !error && validReports.length === 0 && (
          <div
            data-testid="map-empty-state"
            className="absolute inset-0 bg-slate-50/90 z-[450] flex flex-col items-center justify-center p-6 text-center"
          >
            <div className="w-12 h-12 rounded-full bg-slate-200/80 text-slate-500 flex items-center justify-center mb-3">
              <MapPin className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-800">No complaints to display on map</h3>
            <p className="mt-1 text-xs text-slate-500 max-w-md">
              {hasActiveFilters
                ? 'No mapped complaints match your current filter selection. Try adjusting or resetting filters.'
                : 'No complaints with valid geographic coordinates are available yet.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="mt-4 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition"
              >
                Reset Map Filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Selected Report Quick Card (Helpful on small mobile touchscreens) */}
      {selectedReport && (
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-emerald-800">
              Selected: {selectedReport.title}
            </div>
            <div className="text-xs text-slate-600 mt-0.5">
              {selectedReport.location?.address} &bull;{' '}
              {new Date(selectedReport.createdAt).toLocaleDateString()}
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/reports/${selectedReport._id}`)}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition self-start sm:self-auto"
          >
            Open Report Details
          </button>
        </div>
      )}

      {/* Map Legend */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
            Category Marker Colors
          </h4>
          <div className="flex flex-wrap gap-3">
            {Object.entries(CATEGORY_META).map(([key, item]) => (
              <div key={key} className="flex items-center space-x-1.5 text-xs text-slate-700">
                <span
                  className="w-5 h-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center"
                  style={{ backgroundColor: item.color }}
                >
                  {item.glyph}
                </span>
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
            Status Outer Ring Indicators
          </h4>
          <div className="flex flex-wrap gap-3">
            {Object.entries(STATUS_META).map(([key, item]) => (
              <div key={key} className="flex items-center space-x-1.5 text-xs text-slate-700">
                <span
                  className="w-4 h-4 rounded-full bg-slate-200 inline-block"
                  style={{ border: `3px ${item.ringStyle} ${item.ringColor}` }}
                />
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
