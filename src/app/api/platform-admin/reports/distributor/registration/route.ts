import { NextRequest, NextResponse } from 'next/server';
import { getSecurityHeaders } from '@/utils/auth-security';
import { requirePlatformAdminId } from '@/utils/platform-admin-auth';
import { platformAdminMutationRateLimiter } from '@/utils/rateLimiter';
import { auditAdmin } from '@/lib/audit';
import {
  dismissRegistrationInboxOne,
  type RegistrationSource,
} from '@/lib/platformAdminInboxState';

/**
 * DELETE /api/platform-admin/reports/distributor/registration?source=dashboard|marketplace&userId=
 * Dismiss one registration item from the admin bell for this admin only.
 */
export async function DELETE(req: NextRequest) {
  const headers = getSecurityHeaders();
  try {
    const adminId = requirePlatformAdminId(req);

    const rateLimitResponse = await platformAdminMutationRateLimiter(req, adminId);
    if (rateLimitResponse) return rateLimitResponse;

    const { searchParams } = new URL(req.url);
    const sourceRaw = String(searchParams.get('source') || '').trim();
    const userId = parseInt(String(searchParams.get('userId') || ''), 10);
    const source = sourceRaw as RegistrationSource;
    if ((source !== 'dashboard' && source !== 'marketplace') || !Number.isFinite(userId) || userId < 1) {
      return NextResponse.json({ error: 'Invalid registration key' }, { status: 400, headers });
    }

    await dismissRegistrationInboxOne(adminId, { source, userId });

    auditAdmin(req, {
      action: 'report.dismiss_registration',
      resourceType: 'PlatformAdminInboxState',
      resourceId: `${source}:${userId}`,
      actorId: adminId,
    });

    return NextResponse.json({ ok: true, source, userId }, { status: 200, headers });
  } catch (err) {
    if (err instanceof Error && err.message === 'UNAUTHORIZED_PLATFORM_ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
    }
    console.error('platform-admin registration dismiss', err);
    return NextResponse.json({ error: 'Failed to dismiss notification' }, { status: 500, headers });
  }
}
