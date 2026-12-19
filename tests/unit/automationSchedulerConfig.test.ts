import { describe, expect, it } from 'vitest';
import { shouldStartLocalAutomationScheduler } from '@/lib/automations/schedulerConfig';

describe('local automation scheduler startup', () => {
  it('does not start background polling by default', () => {
    expect(shouldStartLocalAutomationScheduler({})).toBe(false);
  });
  it('starts only with explicit opt-in outside Vercel', () => {
    expect(shouldStartLocalAutomationScheduler({ ENABLE_LOCAL_AUTOMATION_SCHEDULER: 'true' })).toBe(true);
    expect(shouldStartLocalAutomationScheduler({ ENABLE_LOCAL_AUTOMATION_SCHEDULER: 'false' })).toBe(false);
    expect(shouldStartLocalAutomationScheduler({ ENABLE_LOCAL_AUTOMATION_SCHEDULER: 'true', VERCEL: '1' })).toBe(false);
  });
  it('never starts during Next.js build phases', () => {
    expect(shouldStartLocalAutomationScheduler({ ENABLE_LOCAL_AUTOMATION_SCHEDULER: 'true', NEXT_PHASE: 'phase-production-build' })).toBe(false);
  });
});
