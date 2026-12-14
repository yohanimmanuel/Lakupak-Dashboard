import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/health/route';

describe('GET /api/health', () => {
  it('returns ok when the database is reachable without role diagnostics', async () => {
    const response = await GET(new NextRequest('http://localhost/api/health'));
    const body = (await response.json()) as {
      ok: boolean;
      db: string;
      dbRole?: unknown;
      rlsGucEnabled?: boolean;
      urlLooksLikeLakuApp?: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.db).toBe('up');
    expect(body.dbRole).toBeUndefined();
    expect(typeof body.rlsGucEnabled).toBe('boolean');
    expect(typeof body.urlLooksLikeLakuApp).toBe('boolean');
  });
});
