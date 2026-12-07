const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const errorHandler = require('./shared/middleware/error.middleware');
const { NotFoundError } = require('./shared/errors/app-error');
const { globalLimiter } = require('./shared/middleware/rate-limit.middleware');

// Import routes
const authRoutes = require('./modules/auth/auth.routes');
const userRoutes = require('./modules/users/user.routes');
const reportRoutes = require('./modules/reports/report.routes');
const departmentRoutes = require('./modules/departments/department.routes');
const notificationRoutes = require('./modules/notifications/notification.routes');
const analyticsRoutes = require('./modules/analytics/analytics.routes');
const slaRoutes = require('./modules/sla/sla.routes');
const employeeApplicationRoutes = require('./modules/employee-applications/employee-application.routes');
const adminEmployeeRoutes = require('./modules/employee-applications/admin-employee.routes');

const app = express();

// Trust reverse proxy (Render, Vercel, etc.) for correct req.ip and rate-limiting
app.set('trust proxy', 1);

// Disable X-Powered-By header to prevent fingerprinting
app.disable('x-powered-by');

// Security HTTP headers via Helmet
const cspConnectOrigins = [
  "'self'",
  'https://fix-my-street-kappa.vercel.app',
  'https://fixmystreet-qa7b.onrender.com'
];
if (env.clientUrl && !cspConnectOrigins.includes(env.clientUrl)) {
  cspConnectOrigins.push(env.clientUrl);
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https://res.cloudinary.com', 'https://images.unsplash.com'],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        connectSrc: cspConnectOrigins
      }
    },
    hsts: env.nodeEnv === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false
  })
);

// Global Rate Limiting
app.use(globalLimiter);

// Global CORS middleware
const allowedOrigins = [
  env.clientUrl,
  'http://localhost:5173',
  'http://localhost:3000'
].filter(Boolean);

if (env.clientUrl && env.clientUrl.includes(',')) {
  env.clientUrl.split(',').forEach((url) => {
    const trimmed = url.trim();
    if (trimmed && !allowedOrigins.includes(trimmed)) {
      allowedOrigins.push(trimmed);
    }
  });
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.replace(/\/$/, '');
      const isAllowed = allowedOrigins.some((allowed) => {
        const normalizedAllowed = allowed.replace(/\/$/, '');
        return normalizedAllowed === '*' || normalizedAllowed === normalizedOrigin;
      });

      if (isAllowed || (env.nodeEnv !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(normalizedOrigin))) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check endpoints (mandatory for deployment monitoring)
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

// Mount module routes with /api/v1, /api, and /v1 aliases for maximum deployment compatibility
app.use('/api/v1/auth', authRoutes);
app.use('/api/auth', authRoutes);
app.use('/v1/auth', authRoutes);

app.use('/api/v1/users', userRoutes);
app.use('/api/users', userRoutes);
app.use('/v1/users', userRoutes);

app.use('/api/v1/reports', reportRoutes);
app.use('/api/reports', reportRoutes);
app.use('/v1/reports', reportRoutes);

app.use('/api/v1/departments', departmentRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/v1/departments', departmentRoutes);

app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/v1/notifications', notificationRoutes);

app.use('/api/v1/analytics', analyticsRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/v1/analytics', analyticsRoutes);

app.use('/api/v1/sla', slaRoutes);
app.use('/api/sla', slaRoutes);
app.use('/v1/sla', slaRoutes);

app.use('/api/v1/department-employee-applications', employeeApplicationRoutes);
app.use('/api/department-employee-applications', employeeApplicationRoutes);
app.use('/v1/department-employee-applications', employeeApplicationRoutes);

app.use('/api/v1/admin', adminEmployeeRoutes);
app.use('/api/admin', adminEmployeeRoutes);
app.use('/v1/admin', adminEmployeeRoutes);

// Catch-all for undefined routes
app.use('*', (req, res, next) => {
  next(new NotFoundError(`Cannot ${req.method} ${req.originalUrl}`));
});

// Centralized error handling
app.use(errorHandler);

module.exports = app;
