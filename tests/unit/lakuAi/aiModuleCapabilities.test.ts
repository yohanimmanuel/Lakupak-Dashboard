import { describe, expect, it } from 'vitest';
import { AI_MODULE_CAPABILITIES, canAiPrepareForm } from '@/lib/lakuAi/aiModuleCapabilities';

describe('AI module capabilities', () => {
  it('never exposes deletion for any module', () => {
    for (const capability of AI_MODULE_CAPABILITIES) {
      expect(canAiPrepareForm(capability.module, 'delete')).toBe(false);
    }
  });

  it('only exposes creation when a form adapter exists', () => {
    for (const capability of AI_MODULE_CAPABILITIES) {
      if (canAiPrepareForm(capability.module, 'create')) {
        expect(capability.formAdapter).not.toBeNull();
      }
    }
  });

  it('does not claim supplier, order or campaign form integration prematurely', () => {
    for (const module of ['suppliers', 'orders', 'offer_campaigns'] as const) {
      expect(canAiPrepareForm(module, 'create')).toBe(false);
      expect(canAiPrepareForm(module, 'update')).toBe(false);
    }
  });
});
