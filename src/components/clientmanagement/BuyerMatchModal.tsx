'use client';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, GitCompare, Loader2, X } from 'lucide-react';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useUserStore } from '@/store/userStore';

type Side = { buyerId: string; storeName: string; owner: string; phone: string; email: string; address: string; status: string };
type Preview = { score: number; signals: string[]; survivorId: string; absorbedId: string; first: Side; second: Side };
const SIGNALS: Record<string, string> = {
  phone_match: 'Same phone', store_match: 'Same store name', store_similar: 'Similar store name',
  owner_match: 'Same owner', owner_similar: 'Similar owner', address_match: 'Same address', address_similar: 'Similar address',
};
export default function BuyerMatchModal({ buyerIds, onClose, onMerged }: { buyerIds: string[]; onClose: () => void; onMerged: () => void }) {
  const userId = useUserStore(s => s.user?.id);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [merging, setMerging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [firstId, secondId] = buyerIds;
  useEffect(() => {
    if (!userId || !firstId || !secondId) { setError('Select two buyers'); setLoading(false); return; }
    let active = true;
    fetchGraphQL<{ previewSelectedBuyerMatch: Preview }>(
      `query PreviewSelectedBuyerMatch($userId: Int!, $firstId: String!, $secondId: String!) {
        previewSelectedBuyerMatch(userId: $userId, firstId: $firstId, secondId: $secondId) {
          score signals survivorId absorbedId
          first { buyerId storeName owner phone email address status }
          second { buyerId storeName owner phone email address status }
        }
      }`, { userId, firstId, secondId },
    ).then(data => { if (active) setPreview(data.previewSelectedBuyerMatch); })
      .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : 'Could not compare buyers'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, firstId, secondId]);
  const merge = async () => {
    if (!userId || !preview || !confirmed || merging) return;
    setMerging(true); setError('');
    try {
      await fetchGraphQL<{ mergeSelectedBuyerMatch: boolean }>(
        `mutation MergeSelectedBuyerMatch($userId: Int!, $firstId: String!, $secondId: String!) {
          mergeSelectedBuyerMatch(userId: $userId, firstId: $firstId, secondId: $secondId)
        }`, { userId, firstId, secondId },
      );
      onMerged();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not merge buyers'); }
    finally { setMerging(false); }
  };
  const card = (b: Side) => <div className="min-w-0 rounded-lg border border-[#e6e6e6] bg-gray-50 p-4">
    <p className="break-words text-sm font-semibold">{b.storeName || 'Unnamed store'}</p>
    <p className="mt-1 break-all text-xs text-gray-500">{b.buyerId}</p>
    <div className="mt-3 space-y-1 text-xs text-gray-700">
      <p>Status: {b.status}</p><p>Owner: {b.owner || '—'}</p><p>Phone: {b.phone || '—'}</p><p>Address: {b.address || '—'}</p>
    </div>
    {preview?.survivorId === b.buyerId && <span className="mt-3 inline-block rounded-full bg-blue-100 px-2 py-1 text-xs font-semibold text-[#0a61d7]">Record to keep</span>}
  </div>;
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
    onMouseDown={e => { if (e.target === e.currentTarget && !merging) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="buyer-match-title"
      className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[#e6e6e6] bg-white p-5 shadow-xl">
      <div className="mb-4 flex items-center justify-between">
        <h2 id="buyer-match-title" className="flex items-center gap-2 text-lg font-bold"><GitCompare className="h-5 w-5 text-[#0a61d7]" /> Match Buyers</h2>
        <button onClick={onClose} disabled={merging} aria-label="Close" className="rounded-lg p-2 hover:bg-gray-100"><X className="h-5 w-5" /></button>
      </div>
      {loading && <p className="flex items-center gap-2 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Comparing buyers…</p>}
      {error && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {preview && !loading && <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{card(preview.first)}{card(preview.second)}</div>
        <div className="my-4 rounded-lg border border-[#e6e6e6] p-4">
          <div className="flex justify-between"><p className="text-sm font-semibold">Match confidence</p><p className="text-xl font-bold text-[#0a61d7]">{preview.score}/100</p></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-[#0a61d7]" style={{ width: `${preview.score}%` }} /></div>
          <div className="mt-3 flex flex-wrap gap-2">{preview.signals.length ? preview.signals.map(sig =>
            <span key={sig} className="rounded-full bg-blue-50 px-2 py-1 text-xs text-[#0a61d7]">{SIGNALS[sig] || sig}</span>
          ) : <span className="text-xs text-amber-700">No matching signals detected</span>}</div>
          <p className="mt-2 text-xs text-gray-600">This score is advisory. A low score never prevents a manual match.</p>
        </div>
        <div className="mb-4 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" /><span>The record marked “Record to keep” retains its Buyer ID. The other record is absorbed, and linked orders and history are transferred. No third Buyer is created.</span>
        </div>
        <label className="mb-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-1 accent-[#0a61d7]" /> I reviewed both records and want to merge them.</label>
      </>}
      <div className="flex justify-end gap-2">
        <button onClick={onClose} disabled={merging} className="rounded-lg border border-[#e6e6e6] px-4 py-2 text-sm font-semibold hover:bg-gray-50">Cancel</button>
        <button onClick={() => void merge()} disabled={!preview || !confirmed || loading || merging}
          className="flex items-center gap-2 rounded-lg bg-[#0a61d7] px-4 py-2 text-sm font-semibold text-white hover:bg-[#084ba6] disabled:opacity-50">
          {merging && <Loader2 className="h-4 w-4 animate-spin" />} Confirm merge
        </button>
      </div>
    </section>
  </div>;
}
