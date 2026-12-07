const app = require('./app');
const env = require('./config/env');
const { connectDatabase } = require('./config/db');
const departmentService = require('./modules/departments/department.service');
const { startSlaScheduler, stopSlaScheduler } = require('./modules/sla/sla.scheduler');

async function startServer() {
  await connectDatabase();
  if (env.nodeEnv !== 'test') {
    await departmentService.seedDefaultDepartments();
    startSlaScheduler();
  }

  const server = app.listen(env.port, () => {
    console.log(`[Server] FixMyStreet API running on http://localhost:${env.port} in ${env.nodeEnv} mode`);
  });

  const shutdown = async () => {
    console.log('\n[Server] Graceful shutdown initiated...');
    stopSlaScheduler();
    server.close(() => {
      console.log('[Server] HTTP server closed');
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  startServer();
}

module.exports = startServer;
