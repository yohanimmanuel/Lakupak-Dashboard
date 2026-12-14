import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/health/route';

describe('GET /api/health', () => {
  it('returns only public liveness fields without diagnostics token (SEC-07)', async () => {
    const response = await GET(new NextRequest('http://localhost/api/health'));
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.db).toBe('up');
    expect(typeof body.ts).toBe('string');
    expect(body.dbRole).toBeUndefined();
    expect(body.rlsGucEnabled).toBeUndefined();
    expect(body.urlLooksLikeLakuApp).toBeUndefined();
    expect(body.commit).toBeUndefined();
    expect(body.dbTlsPeerVerify).toBeUndefined();
  });
});
