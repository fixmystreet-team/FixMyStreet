import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { describe, test, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/api', () => ({
  reportsApi: {
    list: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
    listMap: vi.fn(),
    updateStatus: vi.fn(),
    assign: vi.fn()
  },
  departmentsApi: {
    list: vi.fn()
  },
  analyticsApi: {
    getSummary: vi.fn()
  },
  slaApi: {
    getConfig: vi.fn(),
    updateConfig: vi.fn(),
    getStats: vi.fn(),
    listReports: vi.fn(),
    getGlobalHistory: vi.fn(),
    acknowledgeEscalation: vi.fn(),
    runEscalation: vi.fn(),
    recalculate: vi.fn()
  }
}));

import { reportsApi, departmentsApi, analyticsApi, slaApi } from '../services/api';
import * as AuthContext from '../context/AuthContext';
import CreateReport from '../pages/CreateReport';
import CitizenDashboard from '../pages/CitizenDashboard';
import AdminDashboard from '../pages/AdminDashboard';
import SlaManagementPanel from '../components/sla/SlaManagementPanel';

const sampleConfig = {
  categoryTargets: {
    POTHOLE: 48,
    GARBAGE: 24,
    STREETLIGHT: 36,
    WATER_LEAKAGE: 12,
    INFRASTRUCTURE_OTHER: 72
  },
  priorityMultipliers: {
    LOW: 1.5,
    MEDIUM: 1.0,
    HIGH: 0.5,
    CRITICAL: 0.25
  },
  atRiskThresholdPercent: 25
};

const sampleStats = {
  totalReports: 5,
  onTrack: 2,
  atRisk: 1,
  breached: 1,
  resolved: 1,
  complianceRate: 100
};

const sampleOverdueReport = {
  _id: 'rep-overdue-1',
  title: 'Overflowing Sewer Main',
  category: 'WATER_LEAKAGE',
  priority: 'CRITICAL',
  status: 'IN_PROGRESS',
  location: { address: 'Central Boulevard' },
  citizen: { name: 'Citizen One', email: 'hidden.citizen@example.com' },
  sla: {
    status: 'BREACHED',
    targetHours: 3,
    deadlineAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
    escalationLevel: 2
  }
};

describe('SLA and Escalation Management UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('CreateReport includes priority selector and sends priority in FormData', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { name: 'Citizen', role: 'CITIZEN' },
      isAuthenticated: true
    });
    reportsApi.create.mockResolvedValue({ data: { data: { report: { _id: 'rep-1' } } } });

    render(
      <BrowserRouter>
        <CreateReport />
      </BrowserRouter>
    );

    fireEvent.change(screen.getByLabelText(/Priority Level/i), {
      target: { value: 'CRITICAL' }
    });
    fireEvent.change(screen.getByPlaceholderText(/Hazardous pothole/i), {
      target: { value: 'Dangerous Sinkhole on Main Ave' }
    });
    fireEvent.change(screen.getByPlaceholderText(/Describe the physical condition/i), {
      target: { value: 'Sudden pavement collapse near school crossing requiring urgent barricade.' }
    });
    fireEvent.change(screen.getByPlaceholderText(/5th Cross Road/i), {
      target: { value: '450 Main Avenue' }
    });

    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));

    await waitFor(() => {
      expect(reportsApi.create).toHaveBeenCalledTimes(1);
      const formDataArg = reportsApi.create.mock.calls[0][0];
      expect(formDataArg.get('priority')).toBe('CRITICAL');
    });
  });

  test('CitizenDashboard displays priority and SLA deadline without admin escalation actions', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { name: 'Citizen One', role: 'CITIZEN' },
      isAuthenticated: true
    });
    reportsApi.list.mockResolvedValue({
      data: {
        data: {
          reports: [
            {
              _id: 'cit-rep-1',
              title: 'Flickering Streetlight',
              category: 'STREETLIGHT',
              priority: 'HIGH',
              status: 'ASSIGNED',
              description: 'Dark crosswalk needs repair.',
              location: { address: 'Cedar Street' },
              sla: {
                status: 'AT_RISK',
                targetHours: 18,
                deadlineAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
              }
            }
          ]
        }
      }
    });

    render(
      <BrowserRouter>
        <CitizenDashboard />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Flickering Streetlight')).toBeInTheDocument();
      expect(screen.getByText('High')).toBeInTheDocument();
      expect(screen.getByText(/SLA: At Risk/i)).toBeInTheDocument();
    });

    expect(screen.queryByText(/Run SLA Check Now/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Acknowledge/i)).not.toBeInTheDocument();
  });

  test('AdminDashboard shows SLA health cards, filters, and switches to SLA & Escalations panel', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { name: 'Admin User', role: 'ADMIN' },
      isAuthenticated: true
    });
    reportsApi.list.mockResolvedValue({ data: { data: { reports: [sampleOverdueReport] } } });
    departmentsApi.list.mockResolvedValue({ data: { data: { departments: [] } } });
    analyticsApi.getSummary.mockResolvedValue({
      data: { data: { summary: { totalReports: 5, pendingReviewReports: 1, inProgressReports: 3, resolutionRate: 20 } } }
    });
    slaApi.getStats.mockResolvedValue({ data: { data: { stats: sampleStats } } });
    slaApi.getConfig.mockResolvedValue({ data: { data: { config: sampleConfig } } });
    slaApi.listReports.mockResolvedValue({ data: { data: { reports: [sampleOverdueReport] } } });
    slaApi.getGlobalHistory.mockResolvedValue({ data: { data: { logs: [] } } });

    render(
      <BrowserRouter>
        <AdminDashboard />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/SLA On Track/i)).toBeInTheDocument();
      expect(screen.getByText(/SLA Breached/i)).toBeInTheDocument();
      expect(screen.getByText('Overflowing Sewer Main')).toBeInTheDocument();
      expect(screen.getByText('Citizen One')).toBeInTheDocument();
      expect(screen.queryByText(/hidden\.citizen@example\.com/i)).not.toBeInTheDocument();
      expect(screen.getAllByText('Level 2').length).toBeGreaterThanOrEqual(2);
    });

    // Switch to SLA & Escalations view
    fireEvent.click(screen.getByRole('button', { name: /SLA & Escalations/i }));

    await waitFor(() => {
      expect(screen.getByText(/Overdue & Escalated Complaints/i)).toBeInTheDocument();
      expect(screen.getByText(/SLA Policy Configuration/i)).toBeInTheDocument();
      expect(screen.getByText(/SLA & Escalation Audit Log/i)).toBeInTheDocument();
    });
  });

  test('SlaManagementPanel runs escalation check, acknowledges escalation, and saves config', async () => {
    slaApi.getConfig.mockResolvedValue({ data: { data: { config: sampleConfig } } });
    slaApi.listReports.mockResolvedValue({ data: { data: { reports: [sampleOverdueReport] } } });
    slaApi.getGlobalHistory.mockResolvedValue({
      data: {
        data: {
          logs: [
            {
              _id: 'log-1',
              eventType: 'SLA_ESCALATED',
              actorType: 'SYSTEM',
              escalationLevel: 2,
              note: 'Escalated to Level 2',
              createdAt: new Date().toISOString()
            }
          ]
        }
      }
    });
    slaApi.runEscalation.mockResolvedValue({
      data: { data: { summary: { evaluated: 4, markedAtRisk: 1, breached: 1, escalated: 1 } } }
    });
    slaApi.acknowledgeEscalation.mockResolvedValue({ data: { success: true } });
    slaApi.updateConfig.mockResolvedValue({ data: { data: { config: { ...sampleConfig, atRiskThresholdPercent: 30 } } } });

    render(
      <BrowserRouter>
        <SlaManagementPanel onSlaChanged={vi.fn()} />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Overflowing Sewer Main')).toBeInTheDocument();
      expect(screen.getByText('SLA_ESCALATED')).toBeInTheDocument();
    });

    // Trigger escalation check
    fireEvent.click(screen.getByRole('button', { name: /Run SLA Check Now/i }));
    await waitFor(() => {
      expect(slaApi.runEscalation).toHaveBeenCalledTimes(1);
    });

    // Acknowledge escalation
    fireEvent.click(screen.getByRole('button', { name: /Acknowledge/i }));
    fireEvent.change(screen.getByPlaceholderText(/Describe immediate action taken/i), {
      target: { value: 'Crew dispatched to isolate burst line.' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Acknowledgement/i }));

    await waitFor(() => {
      expect(slaApi.acknowledgeEscalation).toHaveBeenCalledWith('rep-overdue-1', {
        note: 'Crew dispatched to isolate burst line.'
      });
    });

    // Update SLA policy configuration
    fireEvent.change(screen.getByLabelText(/At-risk threshold percent/i), {
      target: { value: '30' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Save SLA Policy/i }));

    await waitFor(() => {
      expect(slaApi.updateConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          atRiskThresholdPercent: 30
        })
      );
    });
  });

  test('SlaManagementPanel confirms and executes Recalculate Existing SLAs, displays summary, and handles errors', async () => {
    slaApi.getConfig.mockResolvedValue({ data: { data: { config: sampleConfig } } });
    slaApi.listReports.mockResolvedValue({ data: { data: { reports: [sampleOverdueReport] } } });
    slaApi.getGlobalHistory.mockResolvedValue({ data: { data: { logs: [] } } });
    slaApi.recalculate.mockResolvedValueOnce({
      data: {
        data: {
          summary: {
            totalEligible: 6,
            updatedCount: 3,
            backfilledCount: 2,
            skippedCount: 1,
            failedCount: 0
          }
        }
      }
    });

    const onSlaChanged = vi.fn();
    render(
      <BrowserRouter>
        <SlaManagementPanel onSlaChanged={onSlaChanged} />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Recalculate Existing SLAs/i })).toBeInTheDocument();
    });

    // Clicking button opens confirmation dialog before calling API
    fireEvent.click(screen.getByRole('button', { name: /Recalculate Existing SLAs/i }));
    expect(slaApi.recalculate).not.toHaveBeenCalled();
    expect(screen.getByText('Confirm SLA Recalculation')).toBeInTheDocument();
    expect(screen.getByText(/original submission dates/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Reason \/ Policy Note/i), {
      target: { value: 'Apply updated SLA targets' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Recalculation/i }));

    await waitFor(() => {
      expect(slaApi.recalculate).toHaveBeenCalledWith({ reason: 'Apply updated SLA targets' });
      expect(screen.getByText(/3 updated, 2 legacy backfilled, 1 skipped, 0 failed/i)).toBeInTheDocument();
      expect(screen.getByText('Legacy backfilled')).toBeInTheDocument();
      expect(onSlaChanged).toHaveBeenCalled();
    });

    // Error handling on failed recalculation
    slaApi.recalculate.mockRejectedValueOnce({
      response: { data: { message: 'Recalculation already in progress' } }
    });
    fireEvent.click(screen.getByRole('button', { name: /Recalculate Existing SLAs/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Recalculation/i }));

    await waitFor(() => {
      expect(screen.getByText('Recalculation already in progress')).toBeInTheDocument();
    });
  });

  test('CitizenDashboard shows SLA Not Assigned for legacy reports without deadlineAt and hides recalculation controls', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { name: 'Citizen One', role: 'CITIZEN' },
      isAuthenticated: true
    });
    reportsApi.list.mockResolvedValue({
      data: {
        data: {
          reports: [
            {
              _id: 'cit-legacy-1',
              title: 'Legacy Unbaselined Complaint',
              category: 'POTHOLE',
              priority: 'MEDIUM',
              status: 'SUBMITTED',
              description: 'No SLA deadline assigned yet.',
              location: { address: 'Old Market Road' },
              sla: { status: 'ON_TRACK', deadlineAt: null }
            }
          ]
        }
      }
    });

    render(
      <BrowserRouter>
        <CitizenDashboard />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Legacy Unbaselined Complaint')).toBeInTheDocument();
      expect(screen.getByText(/SLA: SLA Not Assigned/i)).toBeInTheDocument();
    });

    expect(screen.queryByText(/SLA: On Track/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recalculate Existing SLAs/i })).not.toBeInTheDocument();
  });
});
