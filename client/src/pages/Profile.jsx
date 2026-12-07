import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { usersApi } from '../services/api';
import UserAvatar from '../components/common/UserAvatar';
import {
  Camera,
  Trash2,
  Edit3,
  KeyRound,
  Bell,
  Shield,
  Mail,
  Phone,
  User as UserIcon,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  X
} from 'lucide-react';

const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];

export default function Profile() {
  const { user, updateUser, updateSession } = useAuth();
  const fileInputRef = useRef(null);

  // Loaded profile state
  const [profile, setProfile] = useState(user);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Avatar state
  const [selectedFile, setSelectedFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [avatarProgress, setAvatarProgress] = useState(0);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [removingAvatar, setRemovingAvatar] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const [avatarMessage, setAvatarMessage] = useState({ type: '', text: '' });

  // Edit personal info state
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [nameInput, setNameInput] = useState(user?.name || '');
  const [phoneInput, setPhoneInput] = useState(user?.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState({ type: '', text: '' });

  // Change password state
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState({ type: '', text: '' });

  // Settings state
  const [inAppNotifications, setInAppNotifications] = useState(
    user?.preferences?.inAppNotifications !== false
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState({ type: '', text: '' });

  // Revoke preview object URL on cleanup
  useEffect(() => {
    return () => {
      if (photoPreview) {
        URL.revokeObjectURL(photoPreview);
      }
    };
  }, [photoPreview]);

  // Fetch authoritative user profile from backend on mount
  useEffect(() => {
    let active = true;
    setLoadingProfile(true);
    usersApi
      .getProfile()
      .then((res) => {
        if (!active) return;
        const freshUser = res.data.data.user;
        setProfile(freshUser);
        setNameInput(freshUser.name || '');
        setPhoneInput(freshUser.phone || '');
        setInAppNotifications(freshUser.preferences?.inAppNotifications !== false);
        updateUser(freshUser);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.response?.data?.message || 'Failed to load profile data.');
      })
      .finally(() => {
        if (active) setLoadingProfile(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleFileSelect = (e) => {
    setAvatarMessage({ type: '', text: '' });
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.slice(((file.name.lastIndexOf('.') - 1) >>> 0) + 2).toLowerCase();
    if (!ALLOWED_TYPES.includes(file.type) && !ALLOWED_EXTENSIONS.includes(ext)) {
      setAvatarMessage({
        type: 'error',
        text: 'Only JPEG, JPG, PNG, and WebP images are supported.'
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      setAvatarMessage({
        type: 'error',
        text: 'Profile picture exceeds the 5 MB limit. Please select a smaller image.'
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (photoPreview) {
      URL.revokeObjectURL(photoPreview);
    }

    setSelectedFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const handleCancelAvatarSelection = () => {
    if (photoPreview) {
      URL.revokeObjectURL(photoPreview);
    }
    setSelectedFile(null);
    setPhotoPreview(null);
    setAvatarProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUploadAvatar = async () => {
    if (!selectedFile) return;
    setAvatarMessage({ type: '', text: '' });
    setUploadingAvatar(true);
    setAvatarProgress(10);

    try {
      const formData = new FormData();
      formData.append('avatar', selectedFile);

      const res = await usersApi.uploadAvatar(formData, (progressEvent) => {
        if (progressEvent.total) {
          const pct = Math.round((progressEvent.loaded * 90) / progressEvent.total);
          setAvatarProgress(Math.max(10, pct));
        }
      });

      setAvatarProgress(100);
      const updatedUser = res.data.data.user;
      setProfile(updatedUser);
      updateUser(updatedUser);
      handleCancelAvatarSelection();
      setAvatarMessage({ type: 'success', text: 'Profile picture updated successfully.' });
    } catch (err) {
      setAvatarMessage({
        type: 'error',
        text:
          err.response?.data?.message ||
          err.response?.data?.errors?.[0]?.message ||
          'Failed to upload profile picture.'
      });
      setAvatarProgress(0);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setRemovingAvatar(true);
    setAvatarMessage({ type: '', text: '' });
    try {
      const res = await usersApi.removeAvatar();
      const updatedUser = res.data.data.user;
      setProfile(updatedUser);
      updateUser(updatedUser);
      setShowRemoveConfirm(false);
      handleCancelAvatarSelection();
      setAvatarMessage({ type: 'success', text: 'Profile picture removed.' });
    } catch (err) {
      setAvatarMessage({
        type: 'error',
        text: err.response?.data?.message || 'Failed to remove profile picture.'
      });
      setShowRemoveConfirm(false);
    } finally {
      setRemovingAvatar(false);
    }
  };

  const handleOpenEditProfile = () => {
    setNameInput(profile?.name || '');
    setPhoneInput(profile?.phone || '');
    setProfileMessage({ type: '', text: '' });
    setIsEditingProfile(true);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileMessage({ type: '', text: '' });

    const trimmedName = nameInput.trim();
    const trimmedPhone = phoneInput.trim();

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setProfileMessage({
        type: 'error',
        text: 'Full name must be between 2 and 100 characters.'
      });
      return;
    }

    if (trimmedPhone && !/^\+?[0-9\s\-()]{7,20}$/.test(trimmedPhone)) {
      setProfileMessage({
        type: 'error',
        text: 'Please enter a valid phone number (7–20 digits).'
      });
      return;
    }

    setSavingProfile(true);
    try {
      const res = await usersApi.updateProfile({
        name: trimmedName,
        phone: trimmedPhone
      });
      const updatedUser = res.data.data.user;
      setProfile(updatedUser);
      updateUser(updatedUser);
      setIsEditingProfile(false);
      setProfileMessage({ type: 'success', text: 'Personal information updated.' });
    } catch (err) {
      setProfileMessage({
        type: 'error',
        text:
          err.response?.data?.errors?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to update profile.'
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordMessage({ type: '', text: '' });

    if (newPassword.length < 8) {
      setPasswordMessage({
        type: 'error',
        text: 'New password must be at least 8 characters.'
      });
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPasswordMessage({
        type: 'error',
        text: 'New password and confirmation do not match.'
      });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await usersApi.changePassword({
        currentPassword,
        newPassword,
        confirmNewPassword
      });
      const { user: updatedUser, token: newToken } = res.data.data;
      setProfile(updatedUser);
      updateSession(updatedUser, newToken);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setIsChangingPassword(false);
      setPasswordMessage({
        type: 'success',
        text: 'Password updated successfully. Other active sessions have been signed out.'
      });
    } catch (err) {
      setPasswordMessage({
        type: 'error',
        text:
          err.response?.data?.errors?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to change password.'
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleToggleNotifications = async () => {
    const nextValue = !inAppNotifications;
    setSavingSettings(true);
    setSettingsMessage({ type: '', text: '' });

    try {
      const res = await usersApi.updateProfile({
        preferences: { inAppNotifications: nextValue }
      });
      const updatedUser = res.data.data.user;
      setProfile(updatedUser);
      setInAppNotifications(updatedUser.preferences?.inAppNotifications !== false);
      updateUser(updatedUser);
      setSettingsMessage({
        type: 'success',
        text: nextValue
          ? 'In-app report notifications enabled.'
          : 'In-app report notifications paused.'
      });
    } catch (err) {
      setSettingsMessage({
        type: 'error',
        text: err.response?.data?.message || 'Failed to save notification preference.'
      });
    } finally {
      setSavingSettings(false);
    }
  };

  if (loadingProfile && !profile) {
    return (
      <div className="py-20 text-center text-slate-500 text-sm flex items-center justify-center space-x-2">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
        <span>Loading your profile...</span>
      </div>
    );
  }

  const displayUser = profile || user;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="pb-4 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Profile & Account Settings</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your profile picture, personal details, password security, and notification preferences.
        </p>
      </div>

      {loadError && (
        <div className="p-3 bg-red-50 text-red-700 text-sm rounded-lg flex items-center space-x-2 border border-red-200">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* 1. Profile Header & Avatar Management */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-6">
          <div className="relative flex-shrink-0 self-start sm:self-center">
            <UserAvatar user={displayUser} srcOverride={photoPreview} size="xl" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold text-slate-900 truncate">{displayUser?.name}</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                  displayUser?.role === 'ADMIN'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                {displayUser?.role}
              </span>
            </div>
            <p className="text-sm text-slate-600 mt-1 flex items-center space-x-1.5">
              <Mail className="w-3.5 h-3.5 text-slate-400" />
              <span className="truncate">{displayUser?.email}</span>
            </p>
            {displayUser?.createdAt && (
              <p className="text-xs text-slate-400 mt-1 flex items-center space-x-1.5">
                <Calendar className="w-3.5 h-3.5" />
                <span>Member since {new Date(displayUser.createdAt).toLocaleDateString()}</span>
              </p>
            )}

            {/* Avatar action buttons */}
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileSelect}
                className="hidden"
                aria-label="Choose profile picture"
              />

              <button
                type="button"
                disabled={uploadingAvatar || removingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 transition disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{displayUser?.avatarUrl ? 'Change Photo' : 'Upload Photo'}</span>
              </button>

              {selectedFile && (
                <>
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={handleUploadAvatar}
                    className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition disabled:opacity-50"
                  >
                    {uploadingAvatar && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{uploadingAvatar ? 'Uploading...' : 'Save Photo'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={handleCancelAvatarSelection}
                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 hover:bg-slate-100 transition disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                </>
              )}

              {displayUser?.avatarUrl && !selectedFile && (
                <button
                  type="button"
                  disabled={uploadingAvatar || removingAvatar}
                  onClick={() => setShowRemoveConfirm(true)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 border border-rose-200 transition disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove Photo</span>
                </button>
              )}
            </div>

            <p className="mt-2 text-[11px] text-slate-400">
              Accepted formats: JPEG, PNG, WebP (max 5 MB).
            </p>

            {/* Upload Progress Indicator */}
            {uploadingAvatar && (
              <div className="mt-3 max-w-xs">
                <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-emerald-600 h-1.5 transition-all duration-200"
                    style={{ width: `${avatarProgress}%` }}
                  />
                </div>
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Uploading image ({avatarProgress}%)...
                </span>
              </div>
            )}

            {avatarMessage.text && (
              <div
                className={`mt-3 p-2.5 rounded-lg text-xs flex items-center space-x-2 border ${
                  avatarMessage.type === 'success'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                {avatarMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                )}
                <span>{avatarMessage.text}</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Personal Information Card */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">Personal Information</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Your identity and contact details on FixMyStreet.
            </p>
          </div>
          {!isEditingProfile && (
            <button
              type="button"
              onClick={handleOpenEditProfile}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 transition"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>
          )}
        </div>

        {profileMessage.text && (
          <div
            className={`mt-4 p-3 rounded-lg text-xs flex items-center space-x-2 border ${
              profileMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {profileMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{profileMessage.text}</span>
          </div>
        )}

        {isEditingProfile ? (
          <form onSubmit={handleSaveProfile} className="mt-5 space-y-4 max-w-lg">
            <div>
              <label htmlFor="profile-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Full Name *
              </label>
              <input
                id="profile-name"
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                placeholder="Your full name"
              />
            </div>

            <div>
              <label htmlFor="profile-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                Phone Number (Optional)
              </label>
              <input
                id="profile-phone"
                type="tel"
                maxLength={20}
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                placeholder="e.g. +91 98765 43210"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Email Address (Read-only)
              </label>
              <input
                type="email"
                disabled
                value={displayUser?.email || ''}
                className="w-full px-3 py-2 border border-slate-200 bg-slate-50 text-slate-500 rounded-lg text-sm cursor-not-allowed"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Email addresses serve as your unique login identifier and cannot be modified here.
              </p>
            </div>

            <div className="flex items-center space-x-2 pt-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
              >
                {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{savingProfile ? 'Saving...' : 'Save Changes'}</span>
              </button>
              <button
                type="button"
                disabled={savingProfile}
                onClick={() => {
                  setIsEditingProfile(false);
                  setProfileMessage({ type: '', text: '' });
                }}
                className="px-3 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg transition"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
              <dt className="text-xs font-medium text-slate-500 flex items-center space-x-1.5">
                <UserIcon className="w-3.5 h-3.5 text-slate-400" />
                <span>Full Name</span>
              </dt>
              <dd className="mt-1 font-semibold text-slate-900">{displayUser?.name}</dd>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
              <dt className="text-xs font-medium text-slate-500 flex items-center space-x-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                <span>Email Address</span>
              </dt>
              <dd className="mt-1 font-semibold text-slate-900 break-all">{displayUser?.email}</dd>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
              <dt className="text-xs font-medium text-slate-500 flex items-center space-x-1.5">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                <span>Phone Number</span>
              </dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {displayUser?.phone ? displayUser.phone : <span className="text-slate-400 font-normal">Not provided</span>}
              </dd>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
              <dt className="text-xs font-medium text-slate-500 flex items-center space-x-1.5">
                <Shield className="w-3.5 h-3.5 text-slate-400" />
                <span>Account Role</span>
              </dt>
              <dd className="mt-1 font-semibold text-slate-900">{displayUser?.role}</dd>
            </div>
          </dl>
        )}
      </section>

      {/* 3. Security & Password Management */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">Password & Security</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Update your password regularly. Changing your password invalidates older login sessions.
            </p>
          </div>
          {!isChangingPassword && (
            <button
              type="button"
              onClick={() => {
                setPasswordMessage({ type: '', text: '' });
                setIsChangingPassword(true);
              }}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 transition"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Change Password</span>
            </button>
          )}
        </div>

        {passwordMessage.text && (
          <div
            className={`mt-4 p-3 rounded-lg text-xs flex items-center space-x-2 border ${
              passwordMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {passwordMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{passwordMessage.text}</span>
          </div>
        )}

        {isChangingPassword && (
          <form onSubmit={handleChangePassword} className="mt-5 space-y-4 max-w-lg">
            <div>
              <label htmlFor="current-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Current Password *
              </label>
              <div className="relative">
                <input
                  id="current-password"
                  type={showCurrentPassword ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder="Enter your current password"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword((prev) => !prev)}
                  aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                  className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-600"
                >
                  {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="new-password" className="block text-xs font-semibold text-slate-700 mb-1">
                New Password *
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder="Minimum 8 characters"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-600"
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {newPassword && newPassword.length < 8 && (
                <p className="text-[11px] text-amber-600 mt-1">
                  Password must be at least 8 characters long.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="confirm-new-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Confirm New Password *
              </label>
              <div className="relative">
                <input
                  id="confirm-new-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder="Re-enter your new password"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-600"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {confirmNewPassword && confirmNewPassword !== newPassword && (
                <p className="text-[11px] text-rose-600 mt-1">Passwords do not match.</p>
              )}
            </div>

            <div className="flex items-center space-x-2 pt-2">
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
              >
                {savingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{savingPassword ? 'Updating...' : 'Update Password'}</span>
              </button>
              <button
                type="button"
                disabled={savingPassword}
                onClick={() => {
                  setIsChangingPassword(false);
                  setCurrentPassword('');
                  setNewPassword('');
                  setConfirmNewPassword('');
                  setPasswordMessage({ type: '', text: '' });
                }}
                className="px-3 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg transition"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 4. Account Settings & Preferences */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-6">
        <div className="pb-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">Account Settings</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure functional notifications and view account metadata.
          </p>
        </div>

        {settingsMessage.text && (
          <div
            className={`mt-4 p-3 rounded-lg text-xs flex items-center space-x-2 border ${
              settingsMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {settingsMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{settingsMessage.text}</span>
          </div>
        )}

        <div className="mt-4 divide-y divide-slate-100">
          <div className="py-3 flex items-center justify-between gap-4">
            <div className="flex items-start space-x-3">
              <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 mt-0.5">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">In-App Report Notifications</p>
                <p className="text-xs text-slate-500">
                  Receive in-app status updates when municipal officers review, assign, or resolve your reports.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={inAppNotifications}
              aria-label="Toggle in-app report notifications"
              disabled={savingSettings}
              onClick={handleToggleNotifications}
              className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-50 ${
                inAppNotifications ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-200 ${
                  inAppNotifications ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-500">
            <div>
              <span className="font-semibold text-slate-700">Account ID:</span>{' '}
              <span className="font-mono">{displayUser?._id}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Last Updated:</span>{' '}
              <span>
                {displayUser?.updatedAt ? new Date(displayUser.updatedAt).toLocaleString() : 'N/A'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Confirmation Dialog for Removing Avatar */}
      {showRemoveConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-avatar-title"
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50"
        >
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-xl border border-slate-200">
            <h3 id="remove-avatar-title" className="text-base font-bold text-slate-900">
              Remove Profile Picture?
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Your custom profile photo will be permanently deleted and replaced with the default initials avatar.
            </p>
            <div className="mt-5 flex justify-end space-x-2">
              <button
                type="button"
                disabled={removingAvatar}
                onClick={() => setShowRemoveConfirm(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removingAvatar}
                onClick={handleRemoveAvatar}
                className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg transition disabled:opacity-50"
              >
                {removingAvatar && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{removingAvatar ? 'Removing...' : 'Remove Photo'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
