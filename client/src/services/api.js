import axios from 'axios';

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL || '/api';
const baseURL = rawBaseUrl.endsWith('/api') ? rawBaseUrl : `${rawBaseUrl.replace(/\/$/, '')}/api`;

const api = axios.create({
  baseURL,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor to attach JWT token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor to handle 401 unauthenticated
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const requestUrl = error.config?.url || '';
    if (error.response && error.response.status === 401 && !requestUrl.includes('/users/me/password')) {
      // Token expired or invalid
      if (!window.location.pathname.includes('/login') && !window.location.pathname.includes('/register')) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export const authApi = {
  register: (data) => api.post('/v1/auth/register', data),
  login: (data) => api.post('/v1/auth/login', data),
  getMe: () => api.get('/v1/auth/me')
};

export const usersApi = {
  getProfile: () => api.get('/v1/users/me'),
  updateProfile: (data) => api.patch('/v1/users/me', data),
  uploadAvatar: (formData, onUploadProgress) =>
    api.post('/v1/users/me/avatar', formData, {
      headers: { 'Content-Type': undefined },
      onUploadProgress
    }),
  removeAvatar: () => api.delete('/v1/users/me/avatar'),
  changePassword: (data) => api.patch('/v1/users/me/password', data)
};

export const reportsApi = {
  create: (data) => {
    if (data instanceof FormData) {
      return api.post('/v1/reports', data, {
        headers: { 'Content-Type': undefined }
      });
    }
    return api.post('/v1/reports', data);
  },
  list: (params) => api.get('/v1/reports', { params }),
  listMap: (params) => api.get('/v1/reports/map', { params }),
  getById: (id) => api.get(`/v1/reports/${id}`),
  updateStatus: (id, data) => api.patch(`/v1/reports/${id}/status`, data),
  assignDepartment: (id, data) => api.patch(`/v1/reports/${id}/assign`, data),
  getTimeline: (id, params) => api.get(`/v1/reports/${id}/timeline`, { params }),
  listComments: (id, params) => api.get(`/v1/reports/${id}/comments`, { params }),
  createComment: (id, data) => api.post(`/v1/reports/${id}/comments`, data),
  updateComment: (id, commentId, data) => api.patch(`/v1/reports/${id}/comments/${commentId}`, data),
  deleteComment: (id, commentId) => api.delete(`/v1/reports/${id}/comments/${commentId}`),
  listEvidence: (id, params) => api.get(`/v1/reports/${id}/evidence`, { params }),
  uploadEvidence: (id, formData) =>
    api.post(`/v1/reports/${id}/evidence`, formData, {
      headers: { 'Content-Type': undefined }
    }),
  deleteEvidence: (id, evidenceId) => api.delete(`/v1/reports/${id}/evidence/${evidenceId}`)
};

export const departmentsApi = {
  list: () => api.get('/v1/departments'),
  listPublic: () => api.get('/v1/departments/public'),
  listEmployees: (departmentId) => api.get(`/v1/departments/${departmentId}/employees`),
  create: (data) => api.post('/v1/departments', data)
};

export const employeeApplicationsApi = {
  submit: (formData, onUploadProgress) =>
    api.post('/v1/department-employee-applications', formData, {
      headers: { 'Content-Type': undefined },
      onUploadProgress
    }),
  getMine: () => api.get('/v1/department-employee-applications/me'),
  updateMine: (formData) =>
    api.patch('/v1/department-employee-applications/me', formData, {
      headers: { 'Content-Type': undefined }
    }),
  resubmitMine: (formData, onUploadProgress) =>
    api.post('/v1/department-employee-applications/me/resubmit', formData, {
      headers: { 'Content-Type': undefined },
      onUploadProgress
    }),
  fetchMyDocumentBlob: (docId, download = false) =>
    api.get(`/v1/department-employee-applications/me/documents/${docId}${download ? '?download=1' : ''}`, {
      responseType: 'blob'
    })
};

export const adminEmployeeApi = {
  listApplications: (params) => api.get('/v1/admin/department-employee-applications', { params }),
  getApplicationById: (id) => api.get(`/v1/admin/department-employee-applications/${id}`),
  fetchDocumentBlob: (appId, docId, download = false) =>
    api.get(
      `/v1/admin/department-employee-applications/${appId}/documents/${docId}${download ? '?download=1' : ''}`,
      { responseType: 'blob' }
    ),
  approveApplication: (id, data = {}) =>
    api.patch(`/v1/admin/department-employee-applications/${id}/approve`, data),
  rejectApplication: (id, data) =>
    api.patch(`/v1/admin/department-employee-applications/${id}/reject`, data),
  listEmployees: (params) => api.get('/v1/admin/department-employees', { params }),
  updateEmployeeAccess: (userId, data) =>
    api.patch(`/v1/admin/department-employees/${userId}/status`, data)
};

export const notificationsApi = {
  list: () => api.get('/v1/notifications'),
  markAsRead: (id) => api.patch(`/v1/notifications/${id}/read`)
};

export const analyticsApi = {
  getSummary: () => api.get('/v1/analytics/summary'),
  getOverview: (params) => api.get('/v1/analytics/overview', { params }),
  exportCsv: (params) => api.get('/v1/analytics/export/csv', { params, responseType: 'blob' }),
  exportPdf: (params) => api.get('/v1/analytics/export/pdf', { params, responseType: 'blob' })
};

export const slaApi = {
  getConfig: () => api.get('/v1/sla/config'),
  updateConfig: (data) => api.patch('/v1/sla/config', data),
  getStats: () => api.get('/v1/sla/stats'),
  getDepartmentStats: () => api.get('/v1/sla/department-stats'),
  listReports: (params) => api.get('/v1/sla/reports', { params }),
  getReportSla: (id) => api.get(`/v1/sla/reports/${id}`),
  getReportHistory: (id, params) => api.get(`/v1/sla/reports/${id}/history`, { params }),
  getGlobalHistory: (params) => api.get('/v1/sla/history', { params }),
  acknowledgeEscalation: (id, data) => api.patch(`/v1/sla/reports/${id}/acknowledge`, data),
  runEscalation: () => api.post('/v1/sla/escalate/run'),
  recalculate: (data = {}) => api.post('/v1/sla/recalculate', data)
};

export default api;
