const slaService = require('./sla.service');

let timerHandle = null;
let isStopped = true;

async function resolveIntervalMs(overrideIntervalMs = null) {
  if (typeof overrideIntervalMs === 'number' && overrideIntervalMs > 0) {
    return overrideIntervalMs;
  }

  try {
    const config = await slaService.getConfig();
    const minutes = Number(config?.schedulerIntervalMinutes) || 5;
    return Math.min(Math.max(minutes, 1), 60) * 60 * 1000;
  } catch (err) {
    console.error('[SLA Scheduler] Failed to load interval config, using 5m fallback:', err.message);
    return 5 * 60 * 1000;
  }
}

function scheduleNextRun(overrideIntervalMs = null) {
  if (isStopped) return null;

  resolveIntervalMs(overrideIntervalMs).then((delayMs) => {
    if (isStopped || timerHandle) return;

    timerHandle = setTimeout(async () => {
      timerHandle = null;
      if (isStopped) return;

      try {
        await slaService.runEscalationCycle();
      } catch (err) {
        console.error('[SLA Scheduler] Periodic execution error:', err.message);
      } finally {
        if (!isStopped) {
          scheduleNextRun(overrideIntervalMs);
        }
      }
    }, delayMs);

    if (typeof timerHandle.unref === 'function') {
      timerHandle.unref();
    }
  });

  return timerHandle;
}

/**
 * Start persistent SLA & Escalation periodic evaluation honoring SlaConfig.schedulerIntervalMinutes.
 * Executes an immediate catch-up pass on startup to recover missed breaches during server downtime.
 */
function startSlaScheduler(overrideIntervalMs = null) {
  if (!isStopped || timerHandle) {
    return timerHandle;
  }

  isStopped = false;

  // Catch up immediately on startup for any deadlines crossed while server was down
  slaService.runEscalationCycle().catch((err) => {
    console.error('[SLA Scheduler] Startup catch-up error:', err.message);
  });

  return scheduleNextRun(overrideIntervalMs);
}

function stopSlaScheduler() {
  isStopped = true;
  if (timerHandle) {
    clearTimeout(timerHandle);
    timerHandle = null;
  }
}

module.exports = {
  startSlaScheduler,
  stopSlaScheduler,
  resolveIntervalMs
};
