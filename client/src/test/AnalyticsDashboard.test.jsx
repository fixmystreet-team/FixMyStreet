import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, test, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/api', () => ({
  reportsApi: {
    list: vi.fn(),
    listMap: vi.fn()
  },
  departmentsApi: {
    list: vi.fn()
  },
  analyticsApi: {
    getSummary: vi.fn(),
    getOverview: vi.fn(),
    exportCsv: vi.fn(),
    exportPdf: vi.fn()
  },
  slaApi: {
    getStats: vi.fn()
  }
}));

import { reportsApi, departmentsApi, analyticsApi, slaApi } from '../services/api';
import * as AuthContext from '../context/AuthContext';
import AnalyticsDashboardPanel from '../components/analytics/AnalyticsDashboardPanel';
import AdminDashboard from '../pages/AdminDashboard';
import CitizenDashboard from '../pages/CitizenDashboard';

const sampleDepartments = [
  { _id: 'dept-1', name: 'Public Works Dept', code: 'PWD' },
  { _id: 'dept-2', name: 'Water Authority', code: 'WSS' }
];

const sampleAnalytics = {
  kpis: {
    totalReports: 12,
    pendingReports: 3,
    verifiedReports: 2,
    inProgressReports: 2,
    resolvedReports: 4,
    rejectedReports: 1,
    openReports: 7,
    resolutionRate: 33,
    avgResolutionHours: 14.5,
    fastestResolutionHours: 2.5,
    slowestResolutionHours: 36.0
  },
  distributions: {
    byStatus: [
      { status: 'SUBMITTED', label: 'SUBMITTED', count: 2 },
      { status: 'UNDER_REVIEW', label: 'UNDER REVIEW', count: 1 },
      { status: 'VERIFIED', label: 'VERIFIED', count: 2 },
      { status: 'IN_PROGRESS', label: 'IN PROGRESS', count: 2 },
      { status: 'RESOLVED', label: 'RESOLVED', count: 4 },
      { status: 'REJECTED', label: 'REJECTED', count: 1 }
    ],
    byCategory: [
      { category: 'POTHOLE', label: 'Pothole', count: 6 },
      { category: 'WATER_LEAKAGE', label: 'Water Leakage', count: 6 }
    ],
    byPriority: [
      { priority: 'HIGH', label: 'HIGH', count: 5 },
      { priority: 'MEDIUM', label: 'MEDIUM', count: 7 }
    ],
    byDepartment: [
      {
        departmentId: 'dept-1',
        name: 'Public Works Dept',
        code: 'PWD',
        total: 8,
        open: 5,
        resolved: 3,
        avgResolutionHours: 12.0,
        slaComplianceRate: 67
      }
    ],
    openVsResolved: { open: 7, resolved: 4, rejected: 1 }
  },
  monthlyTrends: [
    { month: '2026-01', label: 'Jan 2026', submitted: 5, resolved: 2 },
    { month: '2026-02', label: 'Feb 2026', submitted: 7, resolved: 2 }
  ],
  resolutionPerformance: {
    totalResolved: 4,
    avgResolutionHours: 14.5,
    fastestResolutionHours: 2.5,
    slowestResolutionHours: 36.0,
    resolvedWithinExpectedTime: 3,
    resolvedAfterExpectedTime: 1,
    byDepartment: []
  },
  slaAnalytics: {
    applicableSlaCount: 11,
    unavailableSlaCount: 0,
    onTrackCount: 4,
    atRiskCount: 2,
    breachedCount: 1,
    resolvedCount: 4,
    resolvedWithinSlaCount: 3,
    resolvedOutsideSlaCount: 1,
    complianceRate: 75,
    byPriority: [
      { priority: 'HIGH', total: 5, breached: 1, complianceRate: 80 }
    ],
    byDepartment: []
  },
  meta: {
    appliedFilters: {},
    generatedAt: '2026-12-07T12:00:00Z',
    isEmpty: false
  }
};

describe('Advanced Analytics & Reporting Frontend Suite', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = vi.fn();
  });

  test('renders KPI cards, charts, SLA breakdown, and monthly trends from API data', async () => {
    analyticsApi.getOverview.mockResolvedValue({ data: { data: { analytics: sampleAnalytics } } });

    render(<AnalyticsDashboardPanel departments={sampleDepartments} />);

    expect(screen.getByText(/Loading advanced analytics/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Complaint Status Distribution')).toBeInTheDocument();
      expect(screen.getByText('Complaints by Category')).toBeInTheDocument();
      expect(screen.getByText('Monthly Complaint Trends (Submitted vs Resolved)')).toBeInTheDocument();
      expect(screen.getByText('SLA Performance Analytics')).toBeInTheDocument();
    });

    expect(screen.getAllByText('14.5h').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('33%')).toBeInTheDocument();
    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Complaint status donut chart/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Monthly complaint trends chart/i })).toBeInTheDocument();
  });

  test('triggers filtered overview requests, resets filters, and displays empty state', async () => {
    analyticsApi.getOverview.mockResolvedValue({ data: { data: { analytics: sampleAnalytics } } });

    render(<AnalyticsDashboardPanel departments={sampleDepartments} />);

    await waitFor(() => {
      expect(analyticsApi.getOverview).toHaveBeenCalledWith({});
    });

    fireEvent.change(screen.getByLabelText(/^Category$/i), { target: { value: 'POTHOLE' } });
    fireEvent.change(screen.getByLabelText(/^Priority$/i), { target: { value: 'HIGH' } });

    await waitFor(() => {
      expect(analyticsApi.getOverview).toHaveBeenLastCalledWith({
        category: 'POTHOLE',
        priority: 'HIGH'
      });
    });

    // Empty state check
    analyticsApi.getOverview.mockResolvedValueOnce({
      data: {
        data: {
          analytics: {
            ...sampleAnalytics,
            kpis: { ...sampleAnalytics.kpis, totalReports: 0 },
            meta: { ...sampleAnalytics.meta, isEmpty: true }
          }
        }
      }
    });

    fireEvent.change(screen.getByLabelText(/^Status$/i), { target: { value: 'REJECTED' } });

    await waitFor(() => {
      expect(screen.getByText(/No complaints match the selected filters/i)).toBeInTheDocument();
    });

    // Reset filters
    analyticsApi.getOverview.mockResolvedValueOnce({ data: { data: { analytics: sampleAnalytics } } });
    fireEvent.click(screen.getAllByRole('button', { name: /Reset Filters/i })[0]);

    await waitFor(() => {
      expect(analyticsApi.getOverview).toHaveBeenLastCalledWith({});
    });
  });

  test('renders error state with retry action when analytics API fails', async () => {
    analyticsApi.getOverview.mockRejectedValueOnce({
      response: { data: { message: 'Analytics aggregation service unavailable' } }
    });

    render(<AnalyticsDashboardPanel departments={sampleDepartments} />);

    await waitFor(() => {
      expect(screen.getByText('Analytics aggregation service unavailable')).toBeInTheDocument();
    });

    analyticsApi.getOverview.mockResolvedValueOnce({ data: { data: { analytics: sampleAnalytics } } });
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getByText('Complaint Status Distribution')).toBeInTheDocument();
    });
  });

  test('exports CSV and PDF with applied filters and blocks duplicate concurrent clicks', async () => {
    analyticsApi.getOverview.mockResolvedValue({ data: { data: { analytics: sampleAnalytics } } });

    let resolveCsv;
    analyticsApi.exportCsv.mockImplementation(
      () => new Promise((resolve) => { resolveCsv = resolve; })
    );
    analyticsApi.exportPdf.mockResolvedValue({
      data: new Blob(['%PDF-1.3'], { type: 'application/pdf' })
    });

    render(<AnalyticsDashboardPanel departments={sampleDepartments} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Export CSV/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: '2026-03-31' } });

    const csvBtn = screen.getByRole('button', { name: /Export CSV/i });
    fireEvent.click(csvBtn);
    fireEvent.click(csvBtn); // duplicate click while in flight

    expect(analyticsApi.exportCsv).toHaveBeenCalledTimes(1);
    expect(analyticsApi.exportCsv).toHaveBeenCalledWith({
      startDate: '2026-01-01',
      endDate: '2026-03-31'
    });

    resolveCsv({ data: new Blob(['Complaint ID\r\n1'], { type: 'text/csv' }) });

    await waitFor(() => {
      expect(URL.createObjectURL).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Export PDF/i }));

    await waitFor(() => {
      expect(analyticsApi.exportPdf).toHaveBeenCalledWith({
        startDate: '2026-01-01',
        endDate: '2026-03-31'
      });
    });
  });

  test('AdminDashboard switches to Analytics & Reports tab while CitizenDashboard never exposes Admin analytics', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
      isAuthenticated: true
    });
    reportsApi.list.mockResolvedValue({ data: { data: { reports: [] } } });
    departmentsApi.list.mockResolvedValue({ data: { data: { departments: sampleDepartments } } });
    analyticsApi.getSummary.mockResolvedValue({
      data: { data: { summary: { totalReports: 12, pendingReviewReports: 3, inProgressReports: 2, resolutionRate: 33 } } }
    });
    analyticsApi.getOverview.mockResolvedValue({ data: { data: { analytics: sampleAnalytics } } });
    slaApi.getStats.mockResolvedValue({
      data: { data: { stats: { onTrack: 4, atRisk: 2, breached: 1, complianceRate: 75 } } }
    });

    const { unmount } = render(
      <MemoryRouter>
        <AdminDashboard />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Analytics & Reports/i }));

    await waitFor(() => {
      expect(screen.getByText('Advanced Analytics & Reporting')).toBeInTheDocument();
      expect(screen.getByText('Complaint Status Distribution')).toBeInTheDocument();
    });

    unmount();

    // Citizen view never exposes Admin analytics controls
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'cit-1', name: 'Citizen One', role: 'CITIZEN' },
      isAuthenticated: true
    });
    render(
      <MemoryRouter>
        <CitizenDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.queryByText('Advanced Analytics & Reporting')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Export CSV/i })).not.toBeInTheDocument();
    });
  });
});
