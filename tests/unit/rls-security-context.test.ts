import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string) => readFileSync(join(process.cwd(), relative), 'utf8');

describe('SEC-01 authenticated RLS contexts', () => {
  it('does not mark authenticated Dashboard, Marketplace or Sales GraphQL requests as bypass', () => {
    const source = read('src/app/api/graphql/route.ts');
    expect(source).toContain("bypassRls: false");
    expect(source).not.toMatch(/bypassRls\s*=\s*true/);
  });

  it('uses a tenant-scoped context for authenticated Dashboard and Marketplace REST auth', () => {
    const source = read('src/utils/auth-helpers.ts');
    expect(source).toContain("principalType: 'dashboard'");
    expect(source).toContain("principalType: 'marketplace' as const");
    expect(source).not.toMatch(/bypassRls:\s*true/);
  });

  it('keeps system bypass in the server-only bootstrap wrapper, not authenticated wrappers', () => {
    const source = read('src/lib/db.ts');
    const authWrapper = source.slice(source.indexOf('export function runAsAuthedDb'), source.indexOf('export function runWithSystemBypassDb'));
    const systemWrapper = source.slice(source.indexOf('export function runWithSystemBypassDb'), source.indexOf('/**\n * Get database security context'));
    expect(authWrapper).toContain('bypassRls: false');
    expect(authWrapper).not.toContain('bypassRls: true');
    expect(systemWrapper).toContain("principalType: 'system'");
    expect(systemWrapper).toContain('bypassRls: true');
  });

  it('does not skip the generic database query limiter for GraphQL requests', () => {
    const source = read('src/app/api/graphql/route.ts');
    const start = source.indexOf('rlsContextForRequest = {');
    const end = source.indexOf('setDbSecurityContext(rlsContextForRequest)', start);
    expect(source.slice(start, end)).not.toContain('skipRateLimit: true');
  });
});

describe('SEC-03 Marketplace row ownership policies', () => {
  it('does not retain permissive OR true policies for MarketplaceUser and Address', () => {
    const hardening = read('prisma/migrations/20261213090000_tenant_scope_marketplace_user_address/migration.sql');
    expect(hardening).toContain('"MarketplaceUser"');
    expect(hardening).toContain('"Address"');
    expect(hardening).not.toMatch(/OR\s+true/i);
  });

  it('scopes Address rows to the authenticated MarketplaceUser', () => {
    const migration = read('prisma/migrations/20261213090000_tenant_scope_marketplace_user_address/migration.sql');
    expect(migration).toContain('"userId" = NULLIF(current_setting(\'app.user_id\', true), \'\')::int');
    expect(migration).toContain("current_setting('app.principal_type', true) = 'marketplace'");
  });
  it('keeps authenticated runAsAuthedDb tenant-scoped', () => {
    const source = read('src/lib/db.ts');
    const start = source.indexOf('export function runAsAuthedDb');
    const end = source.indexOf('export function runWithSystemBypassDb', start);
    const authenticatedWrapper = source.slice(start, end);
    expect(authenticatedWrapper).toContain('bypassRls: false');
    expect(authenticatedWrapper).not.toContain('bypassRls: true');
  });

  it('uses tagged parameterized Prisma raw SQL for the address sequence helper', () => {
    const source = read('src/utils/addressSequence.ts');
    expect(source).toContain('prisma.$executeRaw`');
    expect(source).not.toContain('$executeRawUnsafe');
  });

});
