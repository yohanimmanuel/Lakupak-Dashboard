export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateDashboardEnv } = await import('./lib/validateEnv');
    validateDashboardEnv();

    // Sales Jobs and Automations are not launched yet. Keep their scheduler
    // dormant in development and long-lived Node processes as well as Vercel.
  }
}
