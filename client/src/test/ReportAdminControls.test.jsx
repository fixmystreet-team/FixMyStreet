import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, test, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/api', () => ({
  reportsApi: {
    getById: vi.fn(),
    updateStatus: vi.fn(),
    assignDepartment: vi.fn(),
    getTimeline: vi.fn(),
    listComments: vi.fn(),
    listEvidence: vi.fn(),
    list: vi.fn()
  },
  departmentsApi: {
    list: vi.fn()
  },
  analyticsApi: {
    getSummary: vi.fn()
  },
  slaApi: {
    getStats: vi.fn()
  }
}));

import { reportsApi, departmentsApi, analyticsApi, slaApi } from '../services/api';
import * as AuthContext from '../context/AuthContext';
import ReportDetails from '../pages/ReportDetails';
import AdminDashboard from '../pages/AdminDashboard';

const sampleDepartments = [
  { _id: 'dept-pwd', name: 'Public Works Department', code: 'PWD' },
  { _id: 'dept-wss', name: 'Water Supply & Sewerage', code: 'WSS' }
];

const verifiedReport = {
  _id: 'rep-adm-1',
  title: 'Cracked Storm Drain',
  category: 'WATER_LEAKAGE',
  priority: 'HIGH',
  status: 'VERIFIED',
  description: 'Broken culvert spilling water onto lane.',
  location: { address: '22 Park Street' },
  createdAt: '2026-12-01T10:00:00Z',
  assignedDepartment: null,
  assignedWorker: '',
  sla: { status: 'ON_TRACK', targetHours: 6, deadlineAt: '2026-12-02T10:00:00Z' }
};

function renderReportDetails() {
  return render(
    <MemoryRouter initialEntries={['/reports/rep-adm-1']}>
      <Routes>
        <Route path="/reports/:id" element={<ReportDetails />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Inline Status Management & Department Assignment Controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reportsApi.getTimeline.mockResolvedValue({ data: { data: { timeline: [] } } });
    reportsApi.listComments.mockResolvedValue({ data: { data: { comments: [] } } });
    reportsApi.listEvidence.mockResolvedValue({ data: { data: { evidence: [] } } });
    departmentsApi.list.mockResolvedValue({ data: { data: { departments: sampleDepartments } } });
  });

  test('citizen cannot see inline Admin status or department assignment controls', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'cit-1', name: 'Citizen One', role: 'CITIZEN' },
      isAuthenticated: true
    });
    reportsApi.getById.mockResolvedValue({ data: { data: { report: verifiedReport } } });

    renderReportDetails();

    await waitFor(() => {
      expect(screen.getByText('Cracked Storm Drain')).toBeInTheDocument();
    });

    expect(screen.queryByText('Administrative Actions')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Update Status/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Municipal Department/i)).not.toBeInTheDocument();
  });

  test('admin assigns department without worker name and sees immediate updated department', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
      isAuthenticated: true
    });

    const assignedReport = {
      ...verifiedReport,
      status: 'ASSIGNED',
      assignedDepartment: sampleDepartments[1]
    };

    reportsApi.getById
      .mockResolvedValueOnce({ data: { data: { report: verifiedReport } } })
      .mockResolvedValueOnce({ data: { data: { report: assignedReport } } });

    reportsApi.assignDepartment.mockResolvedValue({ data: { success: true } });

    renderReportDetails();

    await waitFor(() => {
      expect(screen.getByText('Administrative Actions')).toBeInTheDocument();
      expect(screen.getByLabelText(/Municipal Department/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Municipal Department/i), {
      target: { value: 'dept-wss' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Assign Department/i }));

    await waitFor(() => {
      expect(reportsApi.assignDepartment).toHaveBeenCalledWith('rep-adm-1', {
        departmentId: 'dept-wss'
      });
      expect(screen.getByText('Department assignment saved successfully.')).toBeInTheDocument();
      expect(screen.getAllByText('Water Supply & Sewerage').length).toBeGreaterThanOrEqual(1);
    });
  });

  test('failed department assignment displays backend error message clearly', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
      isAuthenticated: true
    });
    reportsApi.getById.mockResolvedValue({ data: { data: { report: verifiedReport } } });
    reportsApi.assignDepartment.mockRejectedValueOnce({
      response: { data: { message: 'Department with ID dept-missing not found' } }
    });

    renderReportDetails();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Assign Department/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Assign Department/i }));

    await waitFor(() => {
      expect(screen.getByText('Department with ID dept-missing not found')).toBeInTheDocument();
    });
  });

  test('admin sees only valid next status transitions and updates status inline without page reload', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
      isAuthenticated: true
    });

    const underReviewReport = { ...verifiedReport, status: 'UNDER_REVIEW' };
    const afterVerifyReport = { ...verifiedReport, status: 'VERIFIED' };

    reportsApi.getById
      .mockResolvedValueOnce({ data: { data: { report: underReviewReport } } })
      .mockResolvedValueOnce({ data: { data: { report: afterVerifyReport } } });

    let resolveStatusCall;
    reportsApi.updateStatus.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStatusCall = resolve;
        })
    );

    renderReportDetails();

    await waitFor(() => {
      expect(screen.getByLabelText(/Select New Status/i)).toBeInTheDocument();
    });

    // Only VERIFIED and REJECTED are valid next transitions from UNDER_REVIEW
    const statusSelect = screen.getByLabelText(/Select New Status/i);
    const optionValues = Array.from(statusSelect.querySelectorAll('option')).map((o) => o.value);
    expect(optionValues).toEqual(['', 'VERIFIED', 'REJECTED']);

    fireEvent.change(statusSelect, { target: { value: 'VERIFIED' } });
    const submitBtn = screen.getByRole('button', { name: /Update Status/i });
    fireEvent.click(submitBtn);
    // Second rapid click while loading should be ignored (duplicate submission prevention)
    fireEvent.click(submitBtn);

    expect(reportsApi.updateStatus).toHaveBeenCalledTimes(1);
    expect(reportsApi.updateStatus).toHaveBeenCalledWith('rep-adm-1', { status: 'VERIFIED' });

    resolveStatusCall({ data: { success: true } });

    await waitFor(() => {
      expect(screen.getByText('Complaint status updated successfully.')).toBeInTheDocument();
      expect(screen.getAllByText('VERIFIED').length).toBeGreaterThanOrEqual(1);
    });
  });

  test('AdminDashboard Assign Dept modal omits empty worker string and sends valid departmentId', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
      isAuthenticated: true
    });
    reportsApi.list.mockResolvedValue({ data: { data: { reports: [verifiedReport] } } });
    analyticsApi.getSummary.mockResolvedValue({
      data: { data: { summary: { totalReports: 1, pendingReviewReports: 0, inProgressReports: 0, resolutionRate: 0 } } }
    });
    slaApi.getStats.mockResolvedValue({
      data: { data: { stats: { onTrack: 1, atRisk: 0, breached: 0, complianceRate: 100 } } }
    });
    reportsApi.assignDepartment.mockResolvedValue({ data: { success: true } });

    render(
      <MemoryRouter>
        <AdminDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Assign Dept/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Assign Dept/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Assignment/i }));

    await waitFor(() => {
      expect(reportsApi.assignDepartment).toHaveBeenCalledWith('rep-adm-1', {
        departmentId: 'dept-pwd'
      });
    });
  });
});
