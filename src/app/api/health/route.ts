import { NextRequest, NextResponse } from 'next/server';
import { getDbTlsStatus, prisma, runWithSystemBypassDb } from '@/lib/db';
import { isLakuAppDatabaseUrl, isRlsGucEnabled } from '@/lib/rlsTransaction';

export const dynamic = 'force-dynamic';

function diagnosticsAuthorized(request: NextRequest): boolean {
  const token = process.env.HEALTH_DIAGNOSTICS_TOKEN?.trim();
  if (!token) return false;
  const auth = request.headers.get('authorization');
  if (auth === `Bearer ${token}`) return true;
  return request.headers.get('x-health-diagnostics-token') === token;
}

/**
 * Public: ok / db / ts only (SEC-07).
 * Role / RLS / TLS / commit diagnostics only when HEALTH_DIAGNOSTICS_TOKEN matches.
 */
export async function GET(request: NextRequest) {
  // Trusted system / ops — health has no tenant principal.
  return runWithSystemBypassDb(async () => {
    const wantDiag = diagnosticsAuthorized(request);
    const payload: {
      ok: boolean;
      db: 'up' | 'down';
      ts: string;
      dbTlsPeerVerify?: boolean;
      rlsGucEnabled?: boolean;
      urlLooksLikeLakuApp?: boolean;
      commit?: string;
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
    };

    try {
      await prisma.$queryRaw`SELECT 1`;
      payload.ok = true;
      payload.db = 'up';

      if (wantDiag) {
        const tls = getDbTlsStatus();
        const commitSha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
        payload.rlsGucEnabled = isRlsGucEnabled();
        payload.urlLooksLikeLakuApp = isLakuAppDatabaseUrl();
        if (commitSha) payload.commit = commitSha.slice(0, 7);
        if (tls.supabase) payload.dbTlsPeerVerify = tls.peerVerify;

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
      }

      return NextResponse.json(payload);
    } catch {
      return NextResponse.json(payload, { status: 503 });
    }
  });
}
