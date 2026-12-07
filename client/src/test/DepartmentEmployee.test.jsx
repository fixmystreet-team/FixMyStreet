import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, test, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/api', () => ({
  departmentsApi: {
    listPublic: vi.fn(),
    list: vi.fn(),
    listEmployees: vi.fn()
  },
  employeeApplicationsApi: {
    submit: vi.fn(),
    getMine: vi.fn(),
    updateMine: vi.fn(),
    resubmitMine: vi.fn(),
    fetchMyDocumentBlob: vi.fn()
  },
  adminEmployeeApi: {
    listApplications: vi.fn(),
    getApplicationById: vi.fn(),
    fetchDocumentBlob: vi.fn(),
    approveApplication: vi.fn(),
    rejectApplication: vi.fn(),
    listEmployees: vi.fn(),
    updateEmployeeAccess: vi.fn()
  },
  reportsApi: {
    list: vi.fn(),
    listMap: vi.fn(),
    getById: vi.fn(),
    updateStatus: vi.fn(),
    getTimeline: vi.fn(),
    listComments: vi.fn(),
    createComment: vi.fn(),
    listEvidence: vi.fn(),
    uploadEvidence: vi.fn()
  },
  slaApi: {
    getDepartmentStats: vi.fn()
  },
  notificationsApi: {
    list: vi.fn().mockResolvedValue({ data: { data: { notifications: [] } } })
  }
}));

vi.mock('../components/map/ComplaintMap', () => ({
  default: ({ reports }) => (
    <div data-testid="mock-department-map">Map Markers: {reports.length}</div>
  )
}));

import {
  departmentsApi,
  employeeApplicationsApi,
  adminEmployeeApi,
  reportsApi,
  slaApi
} from '../services/api';
import * as AuthContext from '../context/AuthContext';
import Navbar from '../components/layout/Navbar';
import DepartmentEmployeeRegister from '../pages/DepartmentEmployeeRegister';
import EmployeeApplicationStatus from '../pages/EmployeeApplicationStatus';
import AdminEmployeeVerification from '../components/admin/AdminEmployeeVerification';
import DepartmentDashboard from '../pages/DepartmentDashboard';
import ReportDetails from '../pages/ReportDetails';

const sampleDepartments = [
  { _id: 'dept-pwd', name: 'Public Works Department', code: 'PWD' },
  { _id: 'dept-wss', name: 'Water Supply & Sewerage', code: 'WSS' }
];

const pendingApplication = {
  _id: 'app-1',
  fullName: 'Vikram Desai',
  email: 'vikram@city.gov',
  phone: '+91 9825001101',
  employeeId: 'PWD-101',
  designation: 'Road Engineer',
  requestedDepartment: sampleDepartments[0],
  status: 'PENDING',
  revisionNumber: 1,
  submittedAt: '2026-12-07T09:00:00Z',
  documents: [
    {
      _id: 'doc-1',
      documentType: 'EMPLOYEE_ID_CARD',
      originalFilename: 'staff-id.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 2048
    }
  ],
  history: []
};

describe('Department Employee Verification & Workspace UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    departmentsApi.listPublic.mockResolvedValue({
      data: { data: { departments: sampleDepartments } }
    });
  });

  test('DepartmentEmployeeRegister validates attachment and submits application FormData', async () => {
    const updateSession = vi.fn();
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: null,
      isAuthenticated: false,
      updateSession
    });

    employeeApplicationsApi.submit.mockResolvedValue({
      data: {
        data: {
          user: { _id: 'u-1', name: 'Vikram Desai', role: 'CITIZEN', employeeStatus: 'PENDING' },
          application: pendingApplication,
          token: 'pending-jwt'
        }
      }
    });

    render(
      <MemoryRouter initialEntries={['/employee/register']}>
        <Routes>
          <Route path="/employee/register" element={<DepartmentEmployeeRegister />} />
          <Route path="/employee/application-status" element={<div>Application Status Screen</div>} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Requested Department/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Vikram Desai' } });
    fireEvent.change(screen.getByLabelText(/Official Email Address/i), {
      target: { value: 'vikram@city.gov' }
    });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), {
      target: { value: '+91 9825001101' }
    });
    fireEvent.change(screen.getByLabelText(/^Password \*/i), { target: { value: 'StaffPass123!' } });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'StaffPass123!' }
    });
    fireEvent.change(screen.getByLabelText(/Employee \/ Staff ID/i), {
      target: { value: 'PWD-101' }
    });
    fireEvent.change(screen.getByLabelText(/Designation/i), {
      target: { value: 'Road Engineer' }
    });

    const fileInput = document.querySelector('input[type="file"]');
    const mockFile = new File(['%PDF-1.4'], 'staff-id.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [mockFile] } });

    fireEvent.click(screen.getByRole('button', { name: /Submit Verification Application/i }));

    await waitFor(() => {
      expect(employeeApplicationsApi.submit).toHaveBeenCalledTimes(1);
      expect(updateSession).toHaveBeenCalled();
      expect(screen.getByText('Application Status Screen')).toBeInTheDocument();
    });
  });

  test('EmployeeApplicationStatus shows rejection reason and supports resubmission', async () => {
    const refreshUser = vi.fn().mockResolvedValue({});
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'u-1', name: 'Vikram Desai', role: 'CITIZEN', employeeStatus: 'REJECTED' },
      isAuthenticated: true,
      refreshUser
    });

    const rejectedApp = {
      ...pendingApplication,
      status: 'REJECTED',
      rejectionReason: 'Blurry ID card scan',
      adminRemarks: 'Upload high-res ID'
    };

    employeeApplicationsApi.getMine.mockResolvedValue({
      data: { data: { application: rejectedApp } }
    });
    employeeApplicationsApi.resubmitMine.mockResolvedValue({
      data: {
        data: {
          application: {
            ...pendingApplication,
            status: 'PENDING',
            revisionNumber: 2,
            resubmittedAt: '2026-12-07T11:00:00Z'
          }
        }
      }
    });

    render(
      <MemoryRouter>
        <EmployeeApplicationStatus />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Blurry ID card scan/i).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /Edit & Resubmit Application/i }));
    fireEvent.click(screen.getByRole('button', { name: /Resubmit for Admin Review/i }));

    await waitFor(() => {
      expect(employeeApplicationsApi.resubmitMine).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Verification Pending Administrator Approval/i)).toBeInTheDocument();
    });
  });

  test('AdminEmployeeVerification lists pending applications, previews docs, and approves', async () => {
    adminEmployeeApi.listApplications.mockResolvedValue({
      data: {
        data: {
          applications: [pendingApplication],
          counts: { pending: 1, approved: 0, rejected: 0 }
        }
      }
    });
    adminEmployeeApi.getApplicationById.mockResolvedValue({
      data: { data: { application: pendingApplication } }
    });
    adminEmployeeApi.approveApplication.mockResolvedValue({
      data: {
        data: {
          application: { ...pendingApplication, status: 'APPROVED' }
        }
      }
    });

    render(
      <MemoryRouter>
        <AdminEmployeeVerification departments={sampleDepartments} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Vikram Desai')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Inspect & Verify/i }));

    await waitFor(() => {
      expect(screen.getByText('Employee Verification Review')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Approve & Activate Employee/i }));

    await waitFor(() => {
      expect(adminEmployeeApi.approveApplication).toHaveBeenCalledWith('app-1', {});
    });
  });

  test('DepartmentDashboard and Navbar render scoped employee workspace, map toggle, and field-work ReportDetails controls', async () => {
    const employeeUser = {
      _id: 'emp-1',
      name: 'Vikram Desai',
      role: 'DEPARTMENT_EMPLOYEE',
      employeeStatus: 'APPROVED',
      employeeId: 'PWD-101',
      designation: 'Road Engineer',
      department: sampleDepartments[0]
    };

    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: employeeUser,
      isAuthenticated: true,
      isAdmin: false,
      isEmployee: true,
      isCitizen: false,
      isPendingApplicant: false,
      isRejectedApplicant: false,
      logout: vi.fn()
    });

    const deptReport = {
      _id: 'rep-pwd-1',
      title: 'Station Road Crater',
      description: 'Deep pothole near bus bay',
      category: 'POTHOLE',
      priority: 'HIGH',
      status: 'ASSIGNED',
      location: { address: 'Station Road', latitude: 23.21, longitude: 72.63 },
      citizen: { name: 'Ramesh Patel' },
      assignedDepartment: sampleDepartments[0],
      assignedEmployee: { _id: 'emp-1', name: 'Vikram Desai', designation: 'Road Engineer' },
      sla: { status: 'ON_TRACK', deadlineAt: '2026-12-09T10:00:00Z', targetHours: 24 },
      createdAt: '2026-12-07T08:00:00Z'
    };

    slaApi.getDepartmentStats.mockResolvedValue({
      data: {
        data: {
          stats: { assignedCount: 1, inProgressCount: 0, resolvedCount: 0, atRiskCount: 0, breachedCount: 0 }
        }
      }
    });
    reportsApi.list.mockResolvedValue({ data: { data: { reports: [deptReport] } } });
    reportsApi.listMap.mockResolvedValue({
      data: { data: { reports: [deptReport], meta: { totalWithCoordinates: 1, missingCoordinatesCount: 0 } } }
    });

    render(
      <MemoryRouter>
        <Navbar />
        <DepartmentDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Department Workspace' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Department Workspace' })).toBeInTheDocument();
      expect(screen.getByText('Station Road Crater')).toBeInTheDocument();
      expect(screen.getByText('Assigned to You')).toBeInTheDocument();
    });
    expect(screen.queryByText('Report Issue')).not.toBeInTheDocument();
    expect(screen.queryByText('Admin Console')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Map View/i }));
    await waitFor(() => {
      expect(screen.getByTestId('mock-department-map')).toHaveTextContent('Map Markers: 1');
    });

    // ReportDetails shows Field-Work Actions (IN_PROGRESS only from ASSIGNED) and hides Admin triage
    reportsApi.getById.mockResolvedValue({ data: { data: { report: deptReport } } });
    reportsApi.getTimeline.mockResolvedValue({ data: { data: { timeline: [] } } });
    reportsApi.listComments.mockResolvedValue({ data: { data: { comments: [] } } });
    reportsApi.listEvidence.mockResolvedValue({ data: { data: { evidence: [] } } });
    reportsApi.updateStatus.mockResolvedValue({ data: { success: true } });

    render(
      <MemoryRouter initialEntries={['/reports/rep-pwd-1']}>
        <Routes>
          <Route path="/reports/:id" element={<ReportDetails />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Department Field-Work Actions')).toBeInTheDocument();
    });
    expect(screen.queryByText('Administrative Actions')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Update Field Work Status/i), {
      target: { value: 'IN_PROGRESS' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Update Work Status/i }));

    await waitFor(() => {
      expect(reportsApi.updateStatus).toHaveBeenCalledWith('rep-pwd-1', { status: 'IN_PROGRESS' });
    });
  });
});
