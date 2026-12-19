export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateDashboardEnv } = await import('./lib/validateEnv');
    validateDashboardEnv();

    const { shouldStartLocalAutomationScheduler } = await import('./lib/automations/schedulerConfig');
    if (shouldStartLocalAutomationScheduler(process.env)) {
      const { startAutomationScheduler } = await import('./lib/automations/scheduler');
      startAutomationScheduler();
    }
  }
}
