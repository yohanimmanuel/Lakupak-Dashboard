import { NextRequest, NextResponse } from 'next/server';
import { loadNavbarGlance } from '@/lib/navbar/glance';
import { setDbSecurityContextFromRequest, runAsAuthedDb } from '@/lib/db';

async function getSessionUserId(): Promise<number | null> {
  const { getServerSession } = await import('next-auth');
  const { authOptions } = await import('@/lib/auth-options');
  const session = await getServerSession(authOptions);
  const raw = session?.user?.id;
  if (!raw) return null;
  const n = Number.parseInt(String(raw), 10);
  return Number.isFinite(n) ? n : null;
}

export async function GET(request: NextRequest) {
  const userId = await getSessionUserId();
  if (userId == null) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return runAsAuthedDb({ userId, principalType: 'dashboard' }, async () => {
  await setDbSecurityContextFromRequest(request, userId, {
    principalType: 'dashboard',
    bypassRls: false,
  });

  try {
    const fresh = request.nextUrl.searchParams.get('fresh') === '1';
    const glance = await loadNavbarGlance(userId, { fresh });
    return NextResponse.json(glance);
  } catch (err) {
    console.error('[navbar-glance]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not load navbar glance.' }, { status: 500 });
  }
  });
}
