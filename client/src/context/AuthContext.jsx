import React, { createContext, useContext, useState, useEffect } from 'react';
import { authApi } from '../services/api';

const AuthContext = createContext(null);

export function getHomeRouteForUser(user) {
  if (!user) return '/login';
  if (user.role === 'ADMIN') return '/admin';
  if (user.role === 'DEPARTMENT_EMPLOYEE' && user.employeeStatus === 'APPROVED') {
    return '/department';
  }
  if (
    user.employeeStatus === 'PENDING' ||
    user.employeeStatus === 'REJECTED' ||
    user.employeeStatus === 'SUSPENDED'
  ) {
    return '/employee/application-status';
  }
  return '/dashboard';
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('user');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setToken] = useState(() => localStorage.getItem('token') || null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function verifyAuth() {
      if (token) {
        try {
          const res = await authApi.getMe();
          setUser(res.data.data.user);
          localStorage.setItem('user', JSON.stringify(res.data.data.user));
        } catch {
          logout();
        }
      }
      setLoading(false);
    }
    verifyAuth();
  }, [token]);

  const login = async (email, password) => {
    const res = await authApi.login({ email, password });
    const { user: userData, token: jwtToken } = res.data.data;
    setUser(userData);
    setToken(jwtToken);
    localStorage.setItem('user', JSON.stringify(userData));
    localStorage.setItem('token', jwtToken);
    return userData;
  };

  const register = async ({ name, email, password, role }) => {
    const res = await authApi.register({ name, email, password, role });
    const { user: userData, token: jwtToken } = res.data.data;
    setUser(userData);
    setToken(jwtToken);
    localStorage.setItem('user', JSON.stringify(userData));
    localStorage.setItem('token', jwtToken);
    return userData;
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    localStorage.removeItem('user');
    localStorage.removeItem('token');
  };

  const updateUser = (userData) => {
    setUser(userData);
    localStorage.setItem('user', JSON.stringify(userData));
  };

  const updateSession = (userData, newToken) => {
    setUser(userData);
    localStorage.setItem('user', JSON.stringify(userData));
    if (newToken) {
      setToken(newToken);
      localStorage.setItem('token', newToken);
    }
  };

  const refreshUser = async () => {
    if (!token) return null;
    const res = await authApi.getMe();
    const freshUser = res.data.data.user;
    updateUser(freshUser);
    return freshUser;
  };

  const isAdmin = user?.role === 'ADMIN';
  const isEmployee = user?.role === 'DEPARTMENT_EMPLOYEE' && user?.employeeStatus === 'APPROVED';
  const isPendingApplicant = !isAdmin && user?.employeeStatus === 'PENDING';
  const isRejectedApplicant = !isAdmin && user?.employeeStatus === 'REJECTED';
  const isCitizen =
    user?.role === 'CITIZEN' &&
    !isPendingApplicant &&
    !isRejectedApplicant &&
    user?.employeeStatus !== 'SUSPENDED';

  const value = {
    user,
    token,
    loading,
    isAuthenticated: !!user,
    isAdmin,
    isEmployee,
    isCitizen,
    isPendingApplicant,
    isRejectedApplicant,
    login,
    register,
    logout,
    updateUser,
    updateSession,
    refreshUser
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
