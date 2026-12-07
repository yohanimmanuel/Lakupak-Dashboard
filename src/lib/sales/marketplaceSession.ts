import { compare } from 'bcryptjs';
import type { NextRequest } from 'next/server';

import { prisma, setDbSecurityContext } from '@/lib/db';
import { signAccessToken, verifyAccessToken } from '@/lib/jwt';
import { findDistributorByReferralCode, normalizeReferralCode } from '@/lib/marketplace/access';

const REVOKED_CLIENT_STATUSES = new Set(['inactive', 'blocked', 'suspended']);

export type SalesBuyerProfile = {
  buyerId: string;
  storeName: string;
  owner: string;
  phone: string;
  email: string;
  address: string;
  businessType: string;
  region: string | null;
  status: string;
};

export type SalesAgentSession = {
  loginId: number;
  salesAgentId: string;
  name: string;
  email: string;
  distributorId: number;
  buyerId: string | null;
  buyer: SalesBuyerProfile | null;
};

export type SalesLoginFailure = {
  ok: false;
  status: number;
  error: string;
  code?: string;
};

export type SalesLoginSuccess = {
  ok: true;
  token: string;
  agent: {
    id: string;
    loginId: number;
    name: string;
    distributorId: number;
  };
  buyers: SalesBuyerProfile[];
  user: { id: number; name: string; email: string; address: string };
};

function isRevokedStatus(status: string | null | undefined): boolean {
  return REVOKED_CLIENT_STATUSES.has(String(status || '').trim().toLowerCase());
}

function toBuyerProfile(row: {
  buyerId: string;
  storeName: string;
  owner: string;
  phone: string;
  email: string;
  address: string;
  businessType: string;
  region: string | null;
  status: string;
}): SalesBuyerProfile {
  return {
    buyerId: row.buyerId,
    storeName: row.storeName,
    owner: row.owner,
    phone: row.phone,
    email: row.email,
    address: row.address,
    businessType: row.businessType,
    region: row.region,
    status: row.status,
  };
}

async function distributorIsOpen(distributorId: number): Promise<boolean> {
  const distributor = await prisma.user.findUnique({
    where: { id: distributorId },
    select: { id: true, isSuspended: true, accountStatus: true },
  });
  return Boolean(distributor && !distributor.isSuspended && distributor.accountStatus === 'active');
}

export async function listAssignedBuyers(salesAgentId: string, distributorId: number): Promise<SalesBuyerProfile[]> {
  const rows = await prisma.salesAgentClient.findMany({
    where: { salesAgentId, buyer: { userId: distributorId } },
    select: {
      buyer: {
        select: {
          buyerId: true,
          storeName: true,
          owner: true,
          phone: true,
          email: true,
          address: true,
          businessType: true,
          region: true,
          status: true,
        },
      },
    },
    orderBy: { buyer: { storeName: 'asc' } },
  });
  return rows
    .map((row) => row.buyer)
    .filter((row) => !isRevokedStatus(row.status))
    .map(toBuyerProfile);
}

export async function getAssignedBuyer(
  salesAgentId: string,
  distributorId: number,
  buyerId: string,
): Promise<SalesBuyerProfile | null> {
  const id = buyerId.trim();
  if (!id) return null;
  const link = await prisma.salesAgentClient.findFirst({
    where: { salesAgentId, buyerId: id, buyer: { userId: distributorId } },
    select: {
      buyer: {
        select: {
          buyerId: true,
          storeName: true,
          owner: true,
          phone: true,
          email: true,
          address: true,
          businessType: true,
          region: true,
          status: true,
        },
      },
    },
  });
  if (!link || isRevokedStatus(link.buyer.status)) return null;
  return toBuyerProfile(link.buyer);
}

export function signSalesAccessToken(agent: { loginId: number; userId: number }, buyerId?: string | null): string {
  return signAccessToken(
    {
      sub: agent.loginId,
      type: 'sales',
      distributorId: agent.userId,
      ...(buyerId ? { buyerId } : {}),
    },
    '30d',
  );
}

/**
 * Username + password + the owning distributor's referral code.
 * Returns null when this username is not a salesman, so marketplace login can answer.
 */
export async function authenticateSalesAgent(input: {
  username: string;
  password: string;
  referralCode: unknown;
}): Promise<SalesLoginSuccess | SalesLoginFailure | null> {
  const username = input.username.trim();
  if (!username || username.includes('@')) return null;

  const agent = await prisma.salesAgent.findUnique({
    where: { username },
    select: {
      id: true,
      loginId: true,
      name: true,
      email: true,
      status: true,
      username: true,
      passwordHash: true,
      userId: true,
    },
  });
  if (!agent?.passwordHash || !agent.userId) return agent ? invalidCredentials() : null;

  const passwordOk = await compare(input.password, agent.passwordHash);
  if (!passwordOk) return invalidCredentials();

  if (String(agent.status || '').toLowerCase() !== 'active') {
    return { ok: false, status: 403, error: 'ACCOUNT_SUSPENDED', code: 'ACCOUNT_SUSPENDED' };
  }

  const code = normalizeReferralCode(input.referralCode);
  if (!code) {
    return {
      ok: false,
      status: 403,
      error: 'Enter the referral code from your distributor to open their storefront.',
      code: 'REFERRAL_CODE_REQUIRED',
    };
  }

  const distributor = await findDistributorByReferralCode(code);
  if (!distributor || distributor.id !== agent.userId) {
    return {
      ok: false,
      status: 400,
      error: 'This referral code is not valid. Check it with your distributor.',
      code: 'REFERRAL_CODE_INVALID',
    };
  }

  if (!(await distributorIsOpen(agent.userId))) {
    return { ok: false, status: 403, error: 'ACCOUNT_SUSPENDED', code: 'ACCOUNT_SUSPENDED' };
  }

  // Assigned clients join Buyer (FORCE RLS). Act as the distributor tenant for reads.
  const distributorUserId = agent.userId;
  if (distributorUserId == null) {
    return invalidCredentials();
  }
  const { runAsAuthedDb } = await import('@/lib/db');
  const buyers = await runAsAuthedDb(
    { userId: distributorUserId, principalType: 'dashboard' },
    () => listAssignedBuyers(agent.id, distributorUserId),
  );
  return {
    ok: true,
    token: signSalesAccessToken({ loginId: agent.loginId, userId: agent.userId }),
    agent: {
      id: agent.id,
      loginId: agent.loginId,
      name: agent.name,
      distributorId: agent.userId,
    },
    buyers,
    user: {
      id: agent.loginId,
      name: agent.name,
      email: agent.email || '',
      address: '',
    },
  };
}

function invalidCredentials(): SalesLoginFailure {
  return { ok: false, status: 401, error: 'Invalid username or password' };
}

export type SalesAuthResult =
  | { ok: true; session: SalesAgentSession }
  | { ok: false; reason: 'missing_token' | 'not_sales' | 'invalid' | 'inactive' };

export async function getAuthenticatedSalesAgent(req: NextRequest): Promise<SalesAuthResult> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return { ok: false, reason: 'missing_token' };

  let loginId: number;
  let distributorId: number | undefined;
  let claimedBuyerId: string | undefined;
  try {
    const payload = verifyAccessToken(authHeader.replace('Bearer ', ''));
    if (payload.type !== 'sales') return { ok: false, reason: 'not_sales' };
    loginId = payload.sub;
    distributorId = payload.distributorId;
    claimedBuyerId = payload.buyerId;
  } catch {
    return { ok: false, reason: 'invalid' };
  }

  // Bind tenant scope early so resolveSalesSession Buyer joins see rows under laku_app.
  if (distributorId) {
    setDbSecurityContext({
      userId: distributorId,
      principalType: 'dashboard',
      bypassRls: true,
      skipRateLimit: true,
    });
  }

  return resolveSalesSession(loginId, distributorId, claimedBuyerId);
}

export async function resolveSalesSession(
  loginId: number,
  distributorId: number | undefined,
  claimedBuyerId: string | undefined,
): Promise<SalesAuthResult> {
  if (!Number.isInteger(loginId) || loginId <= 0 || !distributorId) {
    return { ok: false, reason: 'invalid' };
  }

  const agent = await prisma.salesAgent.findUnique({
    where: { loginId },
    select: {
      id: true,
      loginId: true,
      name: true,
      email: true,
      status: true,
      userId: true,
    },
  });
  if (!agent || agent.userId !== distributorId) return { ok: false, reason: 'invalid' };
  if (String(agent.status || '').toLowerCase() !== 'active') return { ok: false, reason: 'inactive' };
  if (!(await distributorIsOpen(distributorId))) return { ok: false, reason: 'inactive' };

  // Sales JWT sub is loginId; RLS tenant scope is the distributor User.id.
  setDbSecurityContext({
    userId: distributorId,
    principalType: 'dashboard',
    bypassRls: true,
    skipRateLimit: true,
  });

  let buyer: SalesBuyerProfile | null = null;
  if (claimedBuyerId) {
    const link = await prisma.salesAgentClient.findFirst({
      where: {
        salesAgentId: agent.id,
        buyerId: claimedBuyerId,
        buyer: { userId: distributorId },
      },
      select: {
        buyer: {
          select: {
            buyerId: true,
            storeName: true,
            owner: true,
            phone: true,
            email: true,
            address: true,
            businessType: true,
            region: true,
            status: true,
          },
        },
      },
    });
    if (link && !isRevokedStatus(link.buyer.status)) buyer = toBuyerProfile(link.buyer);
  }

  return {
    ok: true,
    session: {
      loginId: agent.loginId,
      salesAgentId: agent.id,
      name: agent.name,
      email: agent.email || '',
      distributorId,
      buyerId: buyer?.buyerId ?? null,
      buyer,
    },
  };
}

/** Segment prices follow the selected client. The catalog itself is the distributor's full published list. */
export async function salesSegmentBusinessType(session: SalesAgentSession): Promise<string | null> {
  if (!session.buyerId) return null;
  const link = await prisma.salesAgentClient.findFirst({
    where: {
      salesAgentId: session.salesAgentId,
      buyerId: session.buyerId,
      buyer: { userId: session.distributorId },
    },
    select: { buyer: { select: { businessType: true, status: true } } },
  });
  if (!link || isRevokedStatus(link.buyer.status)) return null;
  return link.buyer.businessType || null;
}
