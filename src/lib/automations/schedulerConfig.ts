/** Local background loops are opt-in; production cron remains independent. */
export function shouldStartLocalAutomationScheduler(
  env: Pick<NodeJS.ProcessEnv, 'NEXT_PHASE' | 'VERCEL' | 'ENABLE_LOCAL_AUTOMATION_SCHEDULER'>,
): boolean {
  return !(env.NEXT_PHASE ?? '').startsWith('phase-')
    && env.VERCEL !== '1'
    && env.ENABLE_LOCAL_AUTOMATION_SCHEDULER === 'true';
}
