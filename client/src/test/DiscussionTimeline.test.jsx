import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, test, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/api', () => ({
  reportsApi: {
    getById: vi.fn(),
    getTimeline: vi.fn(),
    listComments: vi.fn(),
    createComment: vi.fn(),
    updateComment: vi.fn(),
    deleteComment: vi.fn(),
    listEvidence: vi.fn(),
    uploadEvidence: vi.fn(),
    deleteEvidence: vi.fn()
  }
}));

import { reportsApi } from '../services/api';
import * as AuthContext from '../context/AuthContext';
import ReportDetails from '../pages/ReportDetails';

const sampleReport = {
  _id: 'rep-disc-1',
  title: 'Damaged Footpath Curb',
  category: 'POTHOLE',
  priority: 'HIGH',
  status: 'IN_PROGRESS',
  description: 'Broken curb stones near bus stand.',
  location: { address: 'Gandhi Chowk' },
  createdAt: '2026-12-01T10:00:00Z',
  sla: {
    status: 'ON_TRACK',
    targetHours: 24,
    deadlineAt: '2026-12-02T10:00:00Z'
  }
};

const sampleTimeline = [
  {
    _id: 'tl-1',
    eventType: 'REPORT_CREATED',
    description: 'Complaint submitted (POTHOLE, Priority: HIGH)',
    actorName: 'Citizen One',
    visibility: 'PUBLIC',
    createdAt: '2026-12-01T10:00:00Z'
  },
  {
    _id: 'tl-2',
    eventType: 'WORK_STARTED',
    description: 'Field repair work started',
    actorName: 'Admin Officer',
    visibility: 'PUBLIC',
    previousValue: 'ASSIGNED',
    newValue: 'IN_PROGRESS',
    createdAt: '2026-12-01T12:00:00Z'
  }
];

const samplePublicComment = {
  _id: 'com-1',
  author: { _id: 'cit-1', name: 'Citizen One', role: 'CITIZEN' },
  authorRole: 'CITIZEN',
  body: 'Please cone off the area before evening rush.',
  visibility: 'PUBLIC',
  createdAt: '2026-12-01T10:30:00Z'
};

const sampleInternalNote = {
  _id: 'com-2',
  author: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
  authorRole: 'ADMIN',
  body: 'Internal contractor escalation check completed.',
  visibility: 'INTERNAL',
  createdAt: '2026-12-01T11:00:00Z'
};

const sampleEvidence = {
  _id: 'ev-1',
  url: 'https://res.cloudinary.com/demo/image/upload/v1/fixmystreet/evidence/repaired.jpg',
  caption: 'Concrete poured and cured',
  evidenceType: 'AFTER',
  visibility: 'PUBLIC',
  uploadedBy: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
  createdAt: '2026-12-01T14:00:00Z'
};

function renderReportDetails() {
  return render(
    <MemoryRouter initialEntries={['/reports/rep-disc-1']}>
      <Routes>
        <Route path="/reports/:id" element={<ReportDetails />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Complaint Discussion, Activity Timeline & Evidence UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reportsApi.getById.mockResolvedValue({ data: { data: { report: sampleReport } } });
    reportsApi.getTimeline.mockResolvedValue({ data: { data: { timeline: sampleTimeline } } });
    reportsApi.listComments.mockResolvedValue({ data: { data: { comments: [samplePublicComment] } } });
    reportsApi.listEvidence.mockResolvedValue({ data: { data: { evidence: [sampleEvidence] } } });
  });

  test('renders Timeline, Discussion, and Resolution Evidence sections for citizen and allows public commenting without internal controls', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'cit-1', name: 'Citizen One', role: 'CITIZEN' },
      isAuthenticated: true
    });

    reportsApi.createComment.mockResolvedValue({
      data: {
        data: {
          comment: {
            _id: 'com-new',
            author: { _id: 'cit-1', name: 'Citizen One', role: 'CITIZEN' },
            authorRole: 'CITIZEN',
            body: 'Thank you for starting repair.',
            visibility: 'PUBLIC',
            createdAt: '2026-12-01T15:00:00Z'
          }
        }
      }
    });

    renderReportDetails();

    await waitFor(() => {
      expect(screen.getByText('Complaint Activity Timeline')).toBeInTheDocument();
      expect(screen.getByText('Discussion and Comments')).toBeInTheDocument();
      expect(screen.getByText('Resolution Evidence')).toBeInTheDocument();
    });

    expect(screen.getByText('Field repair work started')).toBeInTheDocument();
    expect(screen.getByText('Please cone off the area before evening rush.')).toBeInTheDocument();
    expect(screen.getByText('Concrete poured and cured')).toBeInTheDocument();

    // Citizen must NOT see internal note visibility selector or admin upload controls
    expect(screen.queryByText(/Internal Note \(Admins Only\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Upload Resolution Evidence/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Write a comment/i), {
      target: { value: 'Thank you for starting repair.' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Post Comment/i }));

    await waitFor(() => {
      expect(reportsApi.createComment).toHaveBeenCalledWith('rep-disc-1', {
        body: 'Thank you for starting repair.'
      });
      expect(screen.getByText('Thank you for starting repair.')).toBeInTheDocument();
    });
  });

  test('admin sees internal notes visually distinguished, can post internal notes, and can upload evidence', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
      isAuthenticated: true
    });

    reportsApi.listComments.mockResolvedValue({
      data: { data: { comments: [samplePublicComment, sampleInternalNote] } }
    });
    reportsApi.createComment.mockResolvedValue({
      data: {
        data: {
          comment: {
            _id: 'com-int-2',
            author: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
            authorRole: 'ADMIN',
            body: 'Verify vendor invoice tomorrow.',
            visibility: 'INTERNAL',
            createdAt: '2026-12-01T16:00:00Z'
          }
        }
      }
    });
    reportsApi.uploadEvidence.mockResolvedValue({
      data: {
        data: {
          evidence: {
            _id: 'ev-2',
            url: 'https://res.cloudinary.com/demo/image/upload/v1/fixmystreet/evidence/final.jpg',
            caption: 'Final curb inspection passed',
            evidenceType: 'COMPLETION',
            visibility: 'PUBLIC',
            uploadedBy: { _id: 'adm-1', name: 'Admin Officer', role: 'ADMIN' },
            createdAt: '2026-12-01T16:30:00Z'
          }
        }
      }
    });

    renderReportDetails();

    await waitFor(() => {
      expect(screen.getByText('Internal contractor escalation check completed.')).toBeInTheDocument();
      expect(screen.getByText('Internal Note')).toBeInTheDocument();
      expect(screen.getByText(/Upload Resolution Evidence/i)).toBeInTheDocument();
    });

    // Switch comment composer to Internal Note
    fireEvent.click(screen.getByLabelText(/Internal Note \(Admins Only\)/i));
    fireEvent.change(screen.getByLabelText(/Write a comment/i), {
      target: { value: 'Verify vendor invoice tomorrow.' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Internal Note/i }));

    await waitFor(() => {
      expect(reportsApi.createComment).toHaveBeenCalledWith('rep-disc-1', {
        body: 'Verify vendor invoice tomorrow.',
        visibility: 'INTERNAL'
      });
    });

    // Upload valid evidence file
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'curb-fixed.jpg', {
      type: 'image/jpeg'
    });
    fireEvent.change(screen.getByLabelText(/Evidence Image/i), {
      target: { files: [file] }
    });
    fireEvent.change(screen.getByLabelText(/Caption \/ Description/i), {
      target: { value: 'Final curb inspection passed' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Upload Evidence/i }));

    await waitFor(() => {
      expect(reportsApi.uploadEvidence).toHaveBeenCalledTimes(1);
      const uploadedForm = reportsApi.uploadEvidence.mock.calls[0][1];
      expect(uploadedForm.get('caption')).toBe('Final curb inspection passed');
      expect(screen.getByText('Final curb inspection passed')).toBeInTheDocument();
    });
  });

  test('renders error state with retry button when timeline API fails', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { _id: 'cit-1', name: 'Citizen One', role: 'CITIZEN' },
      isAuthenticated: true
    });

    reportsApi.getTimeline.mockRejectedValueOnce({
      response: { data: { message: 'Timeline service temporarily unavailable' } }
    });

    renderReportDetails();

    await waitFor(() => {
      expect(screen.getByText('Timeline service temporarily unavailable')).toBeInTheDocument();
    });

    reportsApi.getTimeline.mockResolvedValueOnce({ data: { data: { timeline: sampleTimeline } } });
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getByText('Field repair work started')).toBeInTheDocument();
    });
  });
});
