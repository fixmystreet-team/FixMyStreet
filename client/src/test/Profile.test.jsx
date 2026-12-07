import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import Profile from '../pages/Profile';
import * as AuthContext from '../context/AuthContext';
import { usersApi } from '../services/api';

vi.mock('../services/api', () => ({
  usersApi: {
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    removeAvatar: vi.fn(),
    changePassword: vi.fn()
  }
}));

describe('Profile Page — Frontend Tests', () => {
  const mockUpdateUser = vi.fn();
  const mockUpdateSession = vi.fn();

  const sampleCitizen = {
    _id: 'user_1',
    name: 'Ramesh Patel',
    email: 'ramesh@example.com',
    phone: '+91 98765 43210',
    role: 'CITIZEN',
    avatarUrl: null,
    preferences: { inAppNotifications: true },
    createdAt: '2026-01-15T10:00:00.000Z',
    updatedAt: '2026-01-16T10:00:00.000Z'
  };

  beforeEach(() => {
    vi.clearAllMocks();
    global.URL.createObjectURL = vi.fn(() => 'blob:mock-preview-url');
    global.URL.revokeObjectURL = vi.fn();

    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: sampleCitizen,
      updateUser: mockUpdateUser,
      updateSession: mockUpdateSession,
      isAuthenticated: true
    });
    usersApi.getProfile.mockResolvedValue({ data: { data: { user: sampleCitizen } } });
  });

  test('renders authenticated citizen real profile details', async () => {
    render(
      <BrowserRouter>
        <Profile />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Ramesh Patel').length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText('ramesh@example.com').length).toBeGreaterThan(0);
    expect(screen.getByText('+91 98765 43210')).toBeInTheDocument();
    expect(screen.getAllByText('CITIZEN').length).toBeGreaterThan(0);
  });

  test('allows editing personal name and phone and updates AuthContext', async () => {
    const updated = { ...sampleCitizen, name: 'Ramesh Kumar', phone: '9988776655' };
    usersApi.updateProfile.mockResolvedValue({ data: { data: { user: updated } } });

    render(
      <BrowserRouter>
        <Profile />
      </BrowserRouter>
    );

    await waitFor(() => expect(screen.getByRole('button', { name: /Edit Profile/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Edit Profile/i }));

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Ramesh Kumar' } });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '9988776655' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(usersApi.updateProfile).toHaveBeenCalledWith({
        name: 'Ramesh Kumar',
        phone: '9988776655'
      });
      expect(mockUpdateUser).toHaveBeenCalledWith(updated);
    });
  });

  test('validates avatar selection and uploads valid image', async () => {
    const withAvatar = { ...sampleCitizen, avatarUrl: 'https://res.cloudinary.com/demo/avatar.jpg' };
    usersApi.uploadAvatar.mockResolvedValue({ data: { data: { user: withAvatar } } });

    render(
      <BrowserRouter>
        <Profile />
      </BrowserRouter>
    );

    await waitFor(() => expect(screen.getByLabelText(/Choose profile picture/i)).toBeInTheDocument());

    // Unsupported file type rejected client-side
    const badFile = new File(['hello'], 'doc.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText(/Choose profile picture/i), { target: { files: [badFile] } });
    expect(screen.getByText(/Only JPEG, JPG, PNG, and WebP images are supported/i)).toBeInTheDocument();

    // Valid image previews and saves
    const goodFile = new File(['imgbytes'], 'avatar.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Choose profile picture/i), { target: { files: [goodFile] } });

    expect(screen.getByRole('button', { name: /Save Photo/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Save Photo/i }));

    await waitFor(() => {
      expect(usersApi.uploadAvatar).toHaveBeenCalled();
      expect(mockUpdateUser).toHaveBeenCalledWith(withAvatar);
    });
  });

  test('removes existing avatar after confirmation modal', async () => {
    const userWithPhoto = { ...sampleCitizen, avatarUrl: 'https://res.cloudinary.com/demo/old.jpg' };
    usersApi.getProfile.mockResolvedValue({ data: { data: { user: userWithPhoto } } });
    usersApi.removeAvatar.mockResolvedValue({ data: { data: { user: sampleCitizen } } });

    render(
      <BrowserRouter>
        <Profile />
      </BrowserRouter>
    );

    await waitFor(() => expect(screen.getByRole('button', { name: /Remove Photo/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Remove Photo/i }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const dialogButtons = screen.getAllByRole('button', { name: /Remove Photo/i });
    fireEvent.click(dialogButtons[dialogButtons.length - 1]);

    await waitFor(() => {
      expect(usersApi.removeAvatar).toHaveBeenCalled();
      expect(mockUpdateUser).toHaveBeenCalledWith(sampleCitizen);
    });
  });

  test('changes password and refreshes session token', async () => {
    usersApi.changePassword.mockResolvedValue({
      data: { data: { user: sampleCitizen, token: 'fresh.jwt.token' } }
    });

    render(
      <BrowserRouter>
        <Profile />
      </BrowserRouter>
    );

    await waitFor(() => expect(screen.getByRole('button', { name: /Change Password/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Change Password/i }));

    fireEvent.change(screen.getByLabelText(/^Current Password/i), { target: { value: 'OldPass123!' } });
    fireEvent.change(screen.getByLabelText(/^New Password/i), { target: { value: 'NewPass456!' } });
    fireEvent.change(screen.getByLabelText(/^Confirm New Password/i), { target: { value: 'NewPass456!' } });
    fireEvent.click(screen.getByRole('button', { name: /Update Password/i }));

    await waitFor(() => {
      expect(usersApi.changePassword).toHaveBeenCalledWith({
        currentPassword: 'OldPass123!',
        newPassword: 'NewPass456!',
        confirmNewPassword: 'NewPass456!'
      });
      expect(mockUpdateSession).toHaveBeenCalledWith(sampleCitizen, 'fresh.jwt.token');
    });
  });

  test('toggles in-app notification preference', async () => {
    const toggledUser = { ...sampleCitizen, preferences: { inAppNotifications: false } };
    usersApi.updateProfile.mockResolvedValue({ data: { data: { user: toggledUser } } });

    render(
      <BrowserRouter>
        <Profile />
      </BrowserRouter>
    );

    await waitFor(() => expect(screen.getByRole('switch')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() => {
      expect(usersApi.updateProfile).toHaveBeenCalledWith({
        preferences: { inAppNotifications: false }
      });
      expect(mockUpdateUser).toHaveBeenCalledWith(toggledUser);
    });
  });
});
