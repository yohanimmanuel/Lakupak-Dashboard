import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const modulesRoot = join(process.cwd(), 'src', 'app', 'api', 'graphql', 'modules');

describe('SEC GraphQL auth wrappers', () => {
  it('sales resolvers use withDashboardAuth', () => {
    const src = readFileSync(join(modulesRoot, 'sales', 'index.ts'), 'utf8');
    expect(src).toContain('withDashboardAuth');
    expect(src).toMatch(/salesAgents:\s*withDashboardAuth/);
    expect(src).toMatch(/createSalesAgent:\s*withDashboardAuth/);
  });

  it('dashboardSnapshot uses withDashboardAuth', () => {
    const src = readFileSync(join(modulesRoot, 'dashboard', 'index.ts'), 'utf8');
    expect(src).toMatch(/dashboardSnapshot:\s*withDashboardAuth/);
  });

  it('userActivities requires marketplace actor', () => {
    const src = readFileSync(join(modulesRoot, 'userActivity', 'index.ts'), 'utf8');
    expect(src).toContain('requireMarketplaceActor');
  });

  it('notifications require dashboard principal type', () => {
    const src = readFileSync(join(modulesRoot, 'notifications', 'index.ts'), 'utf8');
    expect(src).toContain('requireDashboardUser');
  });
});

describe('SEC-04 orders GET auth', () => {
  it('getOrdersHandler requires authenticated actor', () => {
    const src = readFileSync(
      join(process.cwd(), 'src', 'services', 'orders', 'getOrders.ts'),
      'utf8',
    );
    expect(src).toContain('getAuthenticatedUserId');
    expect(src).toContain('getAuthenticatedMarketplaceUserId');
    expect(src).toContain("Unauthorized");
  });
});
