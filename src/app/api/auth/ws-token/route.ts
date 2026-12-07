import { NextRequest, NextResponse } from 'next/server';
import { signAccessToken } from '@/lib/jwt';
import { prisma, runWithSystemBypassDb } from '@/lib/db';
import { tokenIssueRateLimiter } from '@/utils/rateLimiter';

/**
 * GET /api/auth/ws-token
 * Returns a short-lived JWT for WebSocket authentication (Dashboard real-time notifications).
 * Requires an active NextAuth session. The JWT sub is the Dashboard User.id.
 */
export async function GET(req: NextRequest) {
  return runWithSystemBypassDb(async () => {
  const { getServerSession } = await import('next-auth');
  const { authOptions } = await import('@/lib/auth-options');
  const session = await getServerSession(authOptions);
  const uid = (session?.user as { id?: string | number } | undefined)?.id;
  if (uid == null) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const userId = typeof uid === 'string' ? parseInt(uid, 10) : Number(uid);
  if (Number.isNaN(userId)) {
    return NextResponse.json({ error: 'Invalid user' }, { status: 400 });
  }

  const rateLimitResponse = await tokenIssueRateLimiter(req, userId, 'dashboard');
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { tokenVersion: true, isSuspended: true, accountStatus: true },
    });
    if (!user || user.isSuspended || (user.accountStatus ?? 'active') === 'pending') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const token = signAccessToken(
      { sub: userId, type: 'dashboard', tv: user.tokenVersion ?? 0 },
      '1h',
    );
    return NextResponse.json({ token });
  } catch (e) {
    return NextResponse.json({ error: 'Failed to issue token' }, { status: 500 });
  }
  });
}
