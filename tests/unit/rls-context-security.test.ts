import { afterEach, describe, expect, it, vi } from 'vitest';
import { isRlsGucEnabled, runWithOptionalRlsTransaction } from '@/lib/rlsTransaction';
import type { PrismaClient } from '@/lib/prisma-generated';

const oldUrl = process.env.DATABASE_URL;
const oldFlag = process.env.DB_APPLY_RLS_GUC;

afterEach(() => {
  if (oldUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = oldUrl;
  if (oldFlag === undefined) delete process.env.DB_APPLY_RLS_GUC;
  else process.env.DB_APPLY_RLS_GUC = oldFlag;
});

describe('RLS configuration and missing context', () => {
  it('rejects contradictory restricted-role configuration', () => {
    process.env.DATABASE_URL = 'postgresql://laku_app:password@localhost:5432/test';
    process.env.DB_APPLY_RLS_GUC = 'false';
    expect(() => isRlsGucEnabled()).toThrow(/requires DB_APPLY_RLS_GUC=true/);
  });

  it('detects encoded restricted-role usernames and requires RLS GUC binding', () => {
    process.env.DATABASE_URL = 'postgresql://laku%5Fapp:password@localhost:5432/test';
    delete process.env.DB_APPLY_RLS_GUC;
    expect(isRlsGucEnabled()).toBe(true);
    process.env.DB_APPLY_RLS_GUC = 'false';
    expect(() => isRlsGucEnabled()).toThrow(/requires DB_APPLY_RLS_GUC=true/);
  });

  it('rejects ambiguous RLS configuration values', () => {
    process.env.DATABASE_URL = 'postgresql://postgres:password@localhost:5432/test';
    process.env.DB_APPLY_RLS_GUC = 'yes';
    expect(() => isRlsGucEnabled()).toThrow(/must be true or false/);
  });

  it('blocks unscoped queries when GUC mode is enabled', async () => {
    process.env.DB_APPLY_RLS_GUC = 'true';
    const query = vi.fn(async () => 'unexpected');
    await expect(runWithOptionalRlsTransaction(
      {} as PrismaClient, 'findMany', 'Order', {}, query, undefined,
    )).rejects.toThrow('Database security context missing');
    expect(query).not.toHaveBeenCalled();
  });

  it('preserves local development without RLS GUC mode', async () => {
    process.env.DB_APPLY_RLS_GUC = 'false';
    process.env.DATABASE_URL = 'postgresql://postgres:password@localhost:5432/test';
    const query = vi.fn(async () => 'ok');
    await expect(runWithOptionalRlsTransaction(
      {} as PrismaClient, 'findMany', 'Order', {}, query, undefined,
    )).resolves.toBe('ok');
    expect(query).toHaveBeenCalledOnce();
  });
});
