import { NextResponse } from 'next/server';
import { getDbTlsStatus, prisma, runWithSystemBypassDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  return runWithSystemBypassDb(async () => {
  const tls = getDbTlsStatus();
  const payload: {
    ok: boolean;
    db: 'up' | 'down';
    ts: string;
    /** Present for Supabase URLs: true when CA is loaded and peer verify is on. */
    dbTlsPeerVerify?: boolean;
  } = {
    ok: false,
    db: 'down',
    ts: new Date().toISOString(),
    ...(tls.supabase ? { dbTlsPeerVerify: tls.peerVerify } : {}),
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    payload.ok = true;
    payload.db = 'up';
    return NextResponse.json(payload);
  } catch {
    return NextResponse.json(payload, { status: 503 });
  }
  });
}
