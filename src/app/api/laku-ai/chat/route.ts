import { NextRequest, NextResponse } from 'next/server';
import { runDistributorAppAssistant } from '@/lib/lakuAi/runDistributorAppAssistant';
import { setDbSecurityContextFromRequest, runWithSystemBypassDb } from '@/lib/db';
import { assistantEventResponse, type AssistantStreamResult } from '@/lib/lakuAi/assistantStream';
import type { AssistantActivity } from '@/lib/lakuAi/aiActivityStatus';

async function getSessionUserId(): Promise<number | null> {
  const { getServerSession } = await import('next-auth');
  const { authOptions } = await import('@/lib/auth-options');
  const session = await getServerSession(authOptions);
  const raw = session?.user?.id;
  if (!raw) return null;
  const n = Number.parseInt(String(raw), 10);
  return Number.isFinite(n) ? n : null;
}

async function runChat(
  userId: number,
  message: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  locale: string | null,
  onStatus: (status: AssistantActivity) => void,
): Promise<AssistantStreamResult | { error: string }> {
  const result = await runDistributorAppAssistant({
    userId,
    message,
    history,
    locale,
    onStatus,
  });

  if (!result.ok) return { error: result.error };

  return {
    reply: result.reply,
    model: result.model,
    recipeId: result.recipeId,
    prospectFill: result.prospectFill,
    prospectFills: result.prospectFills,
    productFill: result.productFill,
    productFills: result.productFills,
    offerFill: result.offerFill,
    offerFills: result.offerFills,
    salesAgentFill: result.salesAgentFill,
    salesAgentFills: result.salesAgentFills,
    salesTeamFill: result.salesTeamFill,
    salesTeamFills: result.salesTeamFills,
    supplierFill: result.supplierFill,
    supplierFills: result.supplierFills,
    campaignFill: result.campaignFill,
    campaignFills: result.campaignFills,
    orderFill: result.orderFill,
    orderFills: result.orderFills,
  };
}

export async function POST(request: NextRequest) {
  return runWithSystemBypassDb(async () => {
  const userId = await getSessionUserId();
  if (userId == null) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  await setDbSecurityContextFromRequest(request, userId);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const message = String(record.message ?? '').trim();
  const locale = typeof record.locale === 'string' ? record.locale : null;
  const historyRaw = Array.isArray(record.history) ? record.history : [];
  const history = historyRaw
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const r = row as Record<string, unknown>;
      const role = r.role === 'assistant' ? 'assistant' : r.role === 'user' ? 'user' : null;
      const content = String(r.content ?? '').trim();
      if (!role || !content) return null;
      return { role, content } as const;
    })
    .filter(Boolean) as Array<{ role: 'user' | 'assistant'; content: string }>;

  if (!message) {
    return NextResponse.json({ error: 'Message is required.' }, { status: 400 });
  }

  return assistantEventResponse((onStatus) => runChat(userId, message, history, locale, onStatus));
  });
}
