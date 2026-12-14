import { NextResponse } from 'next/server';
import { getDbTlsStatus, prisma, runWithSystemBypassDb } from '@/lib/db';
import { isLakuAppDatabaseUrl, isRlsGucEnabled } from '@/lib/rlsTransaction';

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
      /** SEC-07: live role + attributes (null when DB is down). */
      dbRole?: {
        currentUser: string;
        sessionUser: string;
        rolsuper: boolean;
        rolbypassrls: boolean;
        gucEnabled: boolean;
        urlLooksLikeLakuApp: boolean;
      };
    } = {
      ok: false,
      db: 'down',
      ts: new Date().toISOString(),
      ...(tls.supabase ? { dbTlsPeerVerify: tls.peerVerify } : {}),
    };

    try {
      await prisma.$queryRaw`SELECT 1`;
      const roleRows = await prisma.$queryRaw<
        Array<{
          current_user: string;
          session_user: string;
          rolsuper: boolean;
          rolbypassrls: boolean;
        }>
      >`
        SELECT
          current_user::text AS current_user,
          session_user::text AS session_user,
          r.rolsuper,
          r.rolbypassrls
        FROM pg_roles r
        WHERE r.rolname = current_user
      `;
      const role = roleRows[0];
      if (role) {
        payload.dbRole = {
          currentUser: role.current_user,
          sessionUser: role.session_user,
          rolsuper: role.rolsuper,
          rolbypassrls: role.rolbypassrls,
          gucEnabled: isRlsGucEnabled(),
          urlLooksLikeLakuApp: isLakuAppDatabaseUrl(),
        };
      }
      payload.ok = true;
      payload.db = 'up';
      return NextResponse.json(payload);
    } catch {
      return NextResponse.json(payload, { status: 503 });
    }
  });
}
