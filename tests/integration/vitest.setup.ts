import { afterAll, afterEach } from 'vitest';
import { clearSideEffectQueue, waitForSideEffectQueueIdle } from '@/lib/sideEffectQueue';

/**
 * updateOrder / createOrder enqueue fire-and-forget side effects that may
 * console.warn/error after assertions finish. Drain before Vitest tears down
 * the worker so we don't hit EnvironmentTeardownError (onUserConsoleLog pending).
 */
afterEach(async () => {
  await waitForSideEffectQueueIdle(10_000);
});

afterAll(async () => {
  await waitForSideEffectQueueIdle(10_000);
  clearSideEffectQueue();
});
