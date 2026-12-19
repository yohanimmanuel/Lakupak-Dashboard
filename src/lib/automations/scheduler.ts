// Poll every 30 seconds instead of 5 seconds to reduce idle database load on shared-CPU deployments.
const TICK_MS = 30_000;

const globalForScheduler = globalThis as unknown as {
  __lakuAutomationTimer?: ReturnType<typeof setInterval>;
  __lakuAutomationTicking?: boolean;
  __lakuSalesJobTicking?: boolean;
};

export async function tickAutomations(): Promise<{
  checked: number;
  fired: number;
  cartIdle: { checked: number; fired: number };
}> {
  if (globalForScheduler.__lakuAutomationTicking) {
    return {
      checked: 0,
      fired: 0,
      cartIdle: { checked: 0, fired: 0 },
    };
  }
  globalForScheduler.__lakuAutomationTicking = true;
  try {
    const { dispatchDueCartIdleAutomations } = await import('@/lib/automations/engine');
    const cartIdle = await dispatchDueCartIdleAutomations();
    return {
      checked: cartIdle.checked,
      fired: cartIdle.fired,
      cartIdle,
    };
  } finally {
    globalForScheduler.__lakuAutomationTicking = false;
  }
}

async function tickSalesJobReminders(): Promise<void> {
  if (globalForScheduler.__lakuSalesJobTicking) return;
  globalForScheduler.__lakuSalesJobTicking = true;
  try {
    const { tickSalesJobs } = await import('@/lib/salesJobs/tick');
    await tickSalesJobs();
  } finally {
    globalForScheduler.__lakuSalesJobTicking = false;
  }
}

/** Local `next dev` / long-lived Node. Vercel serverless uses /api/cron/automations instead. */
export function startAutomationScheduler(): void {
  if (globalForScheduler.__lakuAutomationTimer) return;
  // Do not launch the two database-heavy jobs concurrently on each tick.
  // This also avoids competing for a single local PostgreSQL connection.
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    void (async () => {
      try {
        await tickAutomations();
      } catch (err) {
        console.error('[automations] scheduler tick failed', err);
      }
      try {
        await tickSalesJobReminders();
      } catch (err) {
        console.error('[sales-jobs] scheduler tick failed', err);
      }
    })().finally(() => {
      running = false;
    });
  };
  tick();
  globalForScheduler.__lakuAutomationTimer = setInterval(tick, TICK_MS);
  globalForScheduler.__lakuAutomationTimer.unref?.();
}
