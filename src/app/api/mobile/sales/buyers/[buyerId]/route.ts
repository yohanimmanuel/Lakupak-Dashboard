import { NextRequest, NextResponse } from 'next/server';
import { prisma, runAsAuthedDb } from '@/lib/db';
import { getAuthenticatedSalesAgent } from '@/lib/sales/marketplaceSession';
import { getSecurityHeaders } from '@/utils/auth-security';

const STATUSES = new Set(['Active', 'Prospect', 'Inactive', 'Blocked']);
type BuyerPatch = {
  storeName?: unknown; owner?: unknown; phone?: unknown; email?: unknown;
  address?: unknown; businessType?: unknown; status?: unknown; businessDescription?: unknown;
};
async function handle(request: NextRequest, buyerId: string, update: boolean) {
  const headers = { ...getSecurityHeaders(), 'Cache-Control': 'no-store' };
  const auth = await getAuthenticatedSalesAgent(request);
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
  return runAsAuthedDb({
    userId: auth.session.distributorId,
    principalType: 'sales',
    storefrontDistributorId: auth.session.distributorId,
  }, async () => {
    const link = await prisma.salesAgentClient.findFirst({
      where: { salesAgentId: auth.session.salesAgentId, buyerId, buyer: { userId: auth.session.distributorId } },
      select: { buyer: { select: {
        buyerId: true, storeName: true, owner: true, phone: true, email: true,
        address: true, businessType: true, status: true, notes: true,
      } } },
    });
    if (!link) return NextResponse.json({ error: 'Buyer not assigned to this Sales agent' }, { status: 403, headers });
    const segments = await prisma.marketSegmentDirectory.findMany({
      where: { userId: auth.session.distributorId },
      select: { mainChannel: true },
      orderBy: { sortOrder: 'asc' },
    });
    const channels = [...new Set(segments.map(s => s.mainChannel.trim()).filter(Boolean))];
    if (!update) return NextResponse.json({ buyer: link.buyer, channels }, { headers });
    let body: BuyerPatch;
    try { body = await request.json() as BuyerPatch; }
    catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400, headers }); }
    const string = (value: unknown) => typeof value === 'string' ? value.trim() : null;
    const storeName = string(body.storeName);
    const owner = string(body.owner);
    const phone = string(body.phone);
    const address = string(body.address);
    if (!storeName || !owner || !phone || !address)
      return NextResponse.json({ error: 'Store name, owner name, phone and address are required' }, { status: 400, headers });
    const email = string(body.email);
    const description = string(body.businessDescription);
    const status = string(body.status);
    const requestedChannel = string(body.businessType);
    if (status && !STATUSES.has(status))
      return NextResponse.json({ error: 'Invalid status' }, { status: 400, headers });
    if (requestedChannel && !channels.some(c => c.toLowerCase() === requestedChannel.toLowerCase()))
      return NextResponse.json({ error: 'Business type must belong to your distributor market segments' }, { status: 400, headers });
    const channel = channels.find(c => c.toLowerCase() === requestedChannel?.toLowerCase()) ?? '';
    const updated = await prisma.buyer.update({
      where: { buyerId: link.buyer.buyerId },
      data: {
        storeName, owner, phone, address, email: email ?? '',
        businessType: channel, status: status ?? link.buyer.status,
        notes: JSON.stringify(description ? [description] : []),
      },
      select: { buyerId: true, storeName: true, owner: true, phone: true, email: true,
        address: true, businessType: true, status: true, notes: true },
    });
    return NextResponse.json({ buyer: updated, channels }, { headers });
  });
}
export async function GET(request: NextRequest, context: { params: Promise<{ buyerId: string }> }) {
  const { buyerId } = await context.params;
  return handle(request, buyerId, false);
}
export async function PUT(request: NextRequest, context: { params: Promise<{ buyerId: string }> }) {
  const { buyerId } = await context.params;
  return handle(request, buyerId, true);
}
