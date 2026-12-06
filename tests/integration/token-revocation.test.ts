import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'crypto';
import { hash } from 'bcryptjs';
import { prisma } from '@/lib/db';
import { signAccessToken } from '@/lib/jwt';
import { POST as logoutPost } from '@/app/api/mobile/auth/logout/route';
import { POST as resetPost } from '@/app/api/auth/reset-password/route';
import { getAuthenticatedMarketplaceUserId, getAuthenticatedUserId } from '@/utils/auth-helpers';
import { ensureIntegrationAuthEnv, resetDb } from './helpers';
import { createMarketplaceBuyer } from './test-fixtures';

function bearerReq(url: string, token: string, method = 'POST') {
  const req = new Request(url, {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      'x-forwarded-for': '127.0.0.1',
    },
  });
  return new NextRequest(req);
}

describe('marketplace tokenVersion revocation (integration)', () => {
  beforeEach(async () => {
    ensureIntegrationAuthEnv();
    await resetDb();
  });

  it('rejects the same JWT after marketplace logout bumps tokenVersion', async () => {
    const buyer = await createMarketplaceBuyer();
    const token = signAccessToken({ sub: buyer.id, type: 'marketplace', tv: 0 });

    const before = await getAuthenticatedMarketplaceUserId(bearerReq('http://localhost/probe', token, 'GET'));
    expect(before.ok).toBe(true);

    const logout = await logoutPost(bearerReq('http://localhost/api/mobile/auth/logout', token));
    expect(logout.status).toBe(200);

    const after = await getAuthenticatedMarketplaceUserId(bearerReq('http://localhost/probe', token, 'GET'));
    expect(after.ok).toBe(false);
    if (!after.ok) expect(after.reason).toBe('invalid_token');

    const row = await prisma.marketplaceUser.findUnique({
      where: { id: buyer.id },
      select: { tokenVersion: true },
    });
    expect(row?.tokenVersion).toBe(1);
  });

  it('rejects old JWT after suspend; unsuspend does not revive the old tv', async () => {
    const buyer = await createMarketplaceBuyer();
    const token = signAccessToken({ sub: buyer.id, type: 'marketplace', tv: 0 });

    await prisma.marketplaceUser.update({
      where: { id: buyer.id },
      data: { isSuspended: true, tokenVersion: { increment: 1 } },
    });

    const suspendedAuth = await getAuthenticatedMarketplaceUserId(bearerReq('http://localhost/probe', token, 'GET'));
    expect(suspendedAuth.ok).toBe(false);

    await prisma.marketplaceUser.update({
      where: { id: buyer.id },
      data: { isSuspended: false },
    });

    // Unsuspend alone must not resurrect the pre-suspend JWT (tv still bumped).
    const afterUnsuspend = await getAuthenticatedMarketplaceUserId(bearerReq('http://localhost/probe', token, 'GET'));
    expect(afterUnsuspend.ok).toBe(false);

    const fresh = signAccessToken({ sub: buyer.id, type: 'marketplace', tv: 1 });
    const freshAuth = await getAuthenticatedMarketplaceUserId(bearerReq('http://localhost/probe', fresh, 'GET'));
    expect(freshAuth.ok).toBe(true);
  });
});

describe('dashboard password reset tokenVersion (integration)', () => {
  beforeEach(async () => {
    ensureIntegrationAuthEnv();
    await resetDb();
  });

  it('increments tokenVersion and invalidates a pre-reset dashboard JWT', async () => {
    const passwordHash = await hash('OldPass1!', 10);
    const user = await prisma.user.create({
      data: { email: 'tv-reset@example.com', password: passwordHash, tokenVersion: 0 },
      select: { id: true, email: true, tokenVersion: true },
    });
    expect(user.tokenVersion).toBe(0);

    const preResetToken = signAccessToken({ sub: user.id, type: 'dashboard', tv: 0 });
    const code = '777777';
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update(code).digest('hex'),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const res = await resetPost(
      new NextRequest(
        new Request('http://localhost/api/auth/reset-password', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.2.1' },
          body: JSON.stringify({ email: user.email, token: code, password: 'NewPass1!' }),
        }),
      ),
    );
    expect(res.status).toBe(200);

    const after = await prisma.user.findUnique({
      where: { id: user.id },
      select: { tokenVersion: true },
    });
    expect(after?.tokenVersion).toBe(1);

    const auth = await getAuthenticatedUserId(
      new NextRequest(
        new Request('http://localhost/probe', {
          headers: { authorization: `Bearer ${preResetToken}` },
        }),
      ),
    );
    expect(auth).toBeNull();
  });
});
