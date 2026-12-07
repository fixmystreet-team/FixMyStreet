const slaService = require('./sla.service');

let intervalHandle = null;

/**
 * Start persistent SLA & Escalation periodic evaluation.
 * Executes an immediate catch-up pass on startup to recover missed breaches during server downtime.
 */
function startSlaScheduler(intervalMs = 5 * 60 * 1000) {
  if (intervalHandle) {
    return intervalHandle;
  }

  // Catch up immediately on startup for any deadlines crossed while server was down
  slaService.runEscalationCycle().catch((err) => {
    console.error('[SLA Scheduler] Startup catch-up error:', err.message);
  });

  intervalHandle = setInterval(() => {
    slaService.runEscalationCycle().catch((err) => {
      console.error('[SLA Scheduler] Periodic execution error:', err.message);
    });
  }, intervalMs);

  // Do not prevent graceful process exit
  if (typeof intervalHandle.unref === 'function') {
    intervalHandle.unref();
  }

  return intervalHandle;
}

function stopSlaScheduler() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}

module.exports = {
  startSlaScheduler,
  stopSlaScheduler
};
