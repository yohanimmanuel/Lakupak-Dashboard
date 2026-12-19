import { describe, expect, it } from 'vitest';
import { isLoopbackHost, isUnsafeProductionServiceUrl } from '@/lib/externalServiceConfig';

describe('production external service URL validation', () => {
  it('detects local-only endpoints', () => {
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('::1')).toBe(true);
    expect(isLoopbackHost('meili.example.com')).toBe(false);
  });
  it('rejects loopback in production but allows local development', () => {
    expect(isUnsafeProductionServiceUrl('http://localhost:7700', true)).toBe(true);
    expect(isUnsafeProductionServiceUrl('http://127.0.0.1:3001/api/marketplace/broadcast', true)).toBe(true);
    expect(isUnsafeProductionServiceUrl('https://search.example.com', true)).toBe(false);
    expect(isUnsafeProductionServiceUrl('http://localhost:7700', false)).toBe(false);
  });
  it('rejects invalid and unsupported URLs', () => {
    expect(isUnsafeProductionServiceUrl('not-a-url', true)).toBe(true);
    expect(isUnsafeProductionServiceUrl('file:///tmp/test', true)).toBe(true);
  });
});
