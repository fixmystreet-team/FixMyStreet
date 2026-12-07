import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { describe, test, expect, vi, beforeEach } from 'vitest';

const {
  mockMarkers,
  mockAddLayer,
  mockClearLayers,
  mockSetView,
  mockFitBounds
} = vi.hoisted(() => {
  const markers = [];
  return {
    mockMarkers: markers,
    mockAddLayer: vi.fn((layer) => markers.push(layer)),
    mockClearLayers: vi.fn(() => {
      markers.length = 0;
    }),
    mockSetView: vi.fn(),
    mockFitBounds: vi.fn()
  };
});

vi.mock('leaflet', () => {
  const mapObj = {
    addLayer: vi.fn(),
    setView: mockSetView,
    fitBounds: mockFitBounds,
    remove: vi.fn()
  };
  return {
    default: {
      map: vi.fn(() => mapObj),
      tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
      divIcon: vi.fn((opts) => opts),
      marker: vi.fn((coords, opts) => ({
        coords,
        opts,
        popupHtml: '',
        bindPopup(html) {
          this.popupHtml = html;
          return this;
        },
        on: vi.fn()
      })),
      layerGroup: vi.fn(() => ({
        clearLayers: mockClearLayers,
        addLayer: mockAddLayer
      }))
    }
  };
});

vi.mock('leaflet.markercluster', () => ({
  MarkerClusterGroup: vi.fn(() => ({
    clearLayers: mockClearLayers,
    addLayer: mockAddLayer
  }))
}));

import ComplaintMap from '../components/map/ComplaintMap';
import CitizenDashboard from '../pages/CitizenDashboard';
import AdminDashboard from '../pages/AdminDashboard';
import * as AuthContext from '../context/AuthContext';
import { reportsApi, departmentsApi, analyticsApi } from '../services/api';
import { hasValidCoordinates, buildReportPopupHtml } from '../utils/mapConfig';

vi.mock('../services/api', () => ({
  reportsApi: {
    list: vi.fn(),
    listMap: vi.fn()
  },
  departmentsApi: {
    list: vi.fn()
  },
  analyticsApi: {
    getSummary: vi.fn()
  }
}));

describe('Interactive Complaint Map — Frontend Tests', () => {
  const sampleReports = [
    {
      _id: 'rep_1',
      title: 'Hazardous Road Pothole',
      category: 'POTHOLE',
      status: 'SUBMITTED',
      createdAt: '2026-11-10T10:00:00.000Z',
      location: { address: '1st Main Road', latitude: 23.2156, longitude: 72.6369 }
    },
    {
      _id: 'rep_2',
      title: 'Broken Park Streetlight',
      category: 'STREETLIGHT',
      status: 'RESOLVED',
      createdAt: '2026-11-12T10:00:00.000Z',
      location: { address: 'Central Park', latitude: 23.225, longitude: 72.648 }
    },
    {
      _id: 'rep_no_coords',
      title: 'Missing GPS Report',
      category: 'GARBAGE',
      status: 'SUBMITTED',
      createdAt: '2026-11-13T10:00:00.000Z',
      location: { address: 'Unknown Lane' }
    }
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockMarkers.length = 0;
  });

  test('renders valid report markers, ignores reports without coordinates, and builds popup summary HTML', () => {
    expect(hasValidCoordinates(sampleReports[0])).toBe(true);
    expect(hasValidCoordinates(sampleReports[2])).toBe(false);

    render(
      <BrowserRouter>
        <ComplaintMap
          reports={sampleReports}
          meta={{ totalWithCoordinates: 2, missingCoordinatesCount: 1 }}
          filters={{ search: '', category: '', status: '', startDate: '', endDate: '' }}
          onFilterChange={vi.fn()}
          onResetFilters={vi.fn()}
        />
      </BrowserRouter>
    );

    expect(mockAddLayer).toHaveBeenCalledTimes(2);
    expect(mockMarkers[0].coords).toEqual([23.2156, 72.6369]);
    expect(mockMarkers[1].coords).toEqual([23.225, 72.648]);

    // Popup includes title, category, status, date, address, and details link
    const popupHtml = mockMarkers[0].popupHtml;
    expect(popupHtml).toContain('Hazardous Road Pothole');
    expect(popupHtml).toContain('Pothole');
    expect(popupHtml).toContain('Submitted');
    expect(popupHtml).toContain('1st Main Road');
    expect(popupHtml).toContain('/reports/rep_1');

    // Escapes XSS in popup HTML
    const xssPopup = buildReportPopupHtml({
      ...sampleReports[0],
      title: '<script>alert(1)</script>'
    });
    expect(xssPopup).not.toContain('<script>');
    expect(xssPopup).toContain('&lt;script&gt;');

    expect(screen.getByText(/2 mapped complaints/i)).toBeInTheDocument();
    expect(screen.getByText(/1 without valid GPS coordinates hidden/i)).toBeInTheDocument();
  });

  test('displays truncation notice when returned markers are fewer than total matching reports', () => {
    render(
      <BrowserRouter>
        <ComplaintMap
          reports={sampleReports.slice(0, 2)}
          meta={{
            totalWithCoordinates: 300,
            returnedCount: 2,
            limit: 2,
            truncated: true,
            missingCoordinatesCount: 4
          }}
          filters={{ search: '', category: '', status: '', startDate: '', endDate: '' }}
          onFilterChange={vi.fn()}
          onResetFilters={vi.fn()}
        />
      </BrowserRouter>
    );

    expect(
      screen.getByText(/Showing 2 of 300 mapped complaints \(results limited — refine filters to view all\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/4 without valid GPS coordinates hidden/i)).toBeInTheDocument();
  });

  test('displays loading, error with retry, empty state, and category/status legend', () => {
    const mockRetry = vi.fn();
    const { rerender } = render(
      <BrowserRouter>
        <ComplaintMap
          reports={[]}
          loading={true}
          filters={{ search: '', category: '', status: '', startDate: '', endDate: '' }}
          onFilterChange={vi.fn()}
          onResetFilters={vi.fn()}
        />
      </BrowserRouter>
    );

    expect(screen.getByTestId('map-loading-state')).toBeInTheDocument();

    rerender(
      <BrowserRouter>
        <ComplaintMap
          reports={[]}
          loading={false}
          error="Network failure"
          onRetry={mockRetry}
          filters={{ search: '', category: '', status: '', startDate: '', endDate: '' }}
          onFilterChange={vi.fn()}
          onResetFilters={vi.fn()}
        />
      </BrowserRouter>
    );

    expect(screen.getByText('Network failure')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(mockRetry).toHaveBeenCalled();

    rerender(
      <BrowserRouter>
        <ComplaintMap
          reports={[]}
          loading={false}
          error=""
          filters={{ search: '', category: 'POTHOLE', status: '', startDate: '', endDate: '' }}
          onFilterChange={vi.fn()}
          onResetFilters={vi.fn()}
        />
      </BrowserRouter>
    );

    expect(screen.getByTestId('map-empty-state')).toBeInTheDocument();
    expect(screen.getByText(/Category Marker Colors/i)).toBeInTheDocument();
    expect(screen.getByText(/Status Outer Ring Indicators/i)).toBeInTheDocument();
  });

  test('triggers category, status, search, date, and reset filter handlers', () => {
    const onFilterChange = vi.fn();
    const onResetFilters = vi.fn();

    render(
      <BrowserRouter>
        <ComplaintMap
          reports={sampleReports}
          filters={{ search: 'Pothole', category: 'POTHOLE', status: 'SUBMITTED', startDate: '', endDate: '' }}
          onFilterChange={onFilterChange}
          onResetFilters={onResetFilters}
        />
      </BrowserRouter>
    );

    fireEvent.change(screen.getByLabelText(/Filter by complaint category/i), {
      target: { value: 'GARBAGE' }
    });
    expect(onFilterChange).toHaveBeenCalledWith('category', 'GARBAGE');

    fireEvent.change(screen.getByLabelText(/Filter by complaint status/i), {
      target: { value: 'RESOLVED' }
    });
    expect(onFilterChange).toHaveBeenCalledWith('status', 'RESOLVED');

    fireEvent.change(screen.getByLabelText(/Search complaints by title or ID/i), {
      target: { value: 'Water' }
    });
    expect(onFilterChange).toHaveBeenCalledWith('search', 'Water');

    fireEvent.change(screen.getByLabelText(/Filter from date/i), {
      target: { value: '2026-11-01' }
    });
    expect(onFilterChange).toHaveBeenCalledWith('startDate', '2026-11-01');

    fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
    expect(onResetFilters).toHaveBeenCalled();
  });

  test('CitizenDashboard toggles to Map View and loads citizen map reports', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { name: 'Citizen One', role: 'CITIZEN' },
      isAuthenticated: true
    });
    reportsApi.list.mockResolvedValue({ data: { data: { reports: [] } } });
    reportsApi.listMap.mockResolvedValue({
      data: {
        data: {
          reports: [sampleReports[0]],
          meta: { totalWithCoordinates: 1, missingCoordinatesCount: 0 }
        }
      }
    });

    render(
      <BrowserRouter>
        <CitizenDashboard />
      </BrowserRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Map View/i }));

    await waitFor(() => {
      expect(reportsApi.listMap).toHaveBeenCalled();
      expect(screen.getByTestId('complaint-map-canvas')).toBeInTheDocument();
    });
  });

  test('AdminDashboard toggles to Hotspot Map and displays complaint hotspots', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { name: 'Admin Officer', role: 'ADMIN' },
      isAuthenticated: true
    });
    reportsApi.list.mockResolvedValue({ data: { data: { reports: [] } } });
    departmentsApi.list.mockResolvedValue({ data: { data: { departments: [] } } });
    analyticsApi.getSummary.mockResolvedValue({
      data: { data: { summary: { totalReports: 1, pendingReviewReports: 1, inProgressReports: 0, resolutionRate: 0 } } }
    });
    reportsApi.listMap.mockResolvedValue({
      data: {
        data: {
          reports: sampleReports.slice(0, 2),
          meta: { totalWithCoordinates: 2, missingCoordinatesCount: 1 }
        }
      }
    });

    render(
      <BrowserRouter>
        <AdminDashboard />
      </BrowserRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Hotspot Map/i }));

    await waitFor(() => {
      expect(reportsApi.listMap).toHaveBeenCalled();
      expect(screen.getByText(/Complaint Hotspots/i)).toBeInTheDocument();
    });
  });
});
