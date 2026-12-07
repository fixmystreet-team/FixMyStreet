import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth, getHomeRouteForUser } from './context/AuthContext';
import Navbar from './components/layout/Navbar';
import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import CitizenDashboard from './pages/CitizenDashboard';
import CreateReport from './pages/CreateReport';
import ReportDetails from './pages/ReportDetails';
import AdminDashboard from './pages/AdminDashboard';
import NotificationsPage from './pages/NotificationsPage';
import Profile from './pages/Profile';
import DepartmentEmployeeRegister from './pages/DepartmentEmployeeRegister';
import EmployeeApplicationStatus from './pages/EmployeeApplicationStatus';
import DepartmentDashboard from './pages/DepartmentDashboard';

function ProtectedRoute({ children, requiredRole, allowApplicant = false }) {
  const { user, isAuthenticated, isPendingApplicant, isRejectedApplicant, isEmployee, loading } = useAuth();

  if (loading) {
    return <div className="py-20 text-center text-slate-500 text-sm">Verifying authentication...</div>;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if ((isPendingApplicant || isRejectedApplicant) && !allowApplicant) {
    return <Navigate to="/employee/application-status" replace />;
  }

  if (requiredRole === 'DEPARTMENT_EMPLOYEE' && !isEmployee) {
    return <Navigate to={getHomeRouteForUser(user)} replace />;
  }

  if (requiredRole && user.role !== requiredRole) {
    return <Navigate to={getHomeRouteForUser(user)} replace />;
  }

  return children;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
          <Navbar />
          <main className="flex-1">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/employee/register" element={<DepartmentEmployeeRegister />} />

              {/* Department Employee Application Status (Pending / Rejected / Approved) */}
              <Route
                path="/employee/application-status"
                element={
                  <ProtectedRoute allowApplicant={true}>
                    <EmployeeApplicationStatus />
                  </ProtectedRoute>
                }
              />

              {/* Approved Department Employee Workspace */}
              <Route
                path="/department"
                element={
                  <ProtectedRoute requiredRole="DEPARTMENT_EMPLOYEE">
                    <DepartmentDashboard />
                  </ProtectedRoute>
                }
              />

              {/* Citizen routes */}
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute requiredRole="CITIZEN">
                    <CitizenDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports/new"
                element={
                  <ProtectedRoute requiredRole="CITIZEN">
                    <CreateReport />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports/:id"
                element={
                  <ProtectedRoute>
                    <ReportDetails />
                  </ProtectedRoute>
                }
              />

              {/* Shared notifications route */}
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute allowApplicant={true}>
                    <NotificationsPage />
                  </ProtectedRoute>
                }
              />

              {/* Shared user profile & account management route */}
              <Route
                path="/profile"
                element={
                  <ProtectedRoute allowApplicant={true}>
                    <Profile />
                  </ProtectedRoute>
                }
              />

              {/* Admin console */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute requiredRole="ADMIN">
                    <AdminDashboard />
                  </ProtectedRoute>
                }
              />

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </AuthProvider>
    </BrowserRouter>
  );
}
