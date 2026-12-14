'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { History, Loader2, RotateCcw, X } from 'lucide-react';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useUserStore } from '@/store/userStore';

type Side = { name: string; status: string | null };
type MergeRow = { id: string; existingClientId: string; createdAt: string; existing: Side; incoming: Side };
export default function MergedBuyersModal({ onClose, onUnmerged }: { onClose: () => void; onUnmerged: () => void }) {
  const userId = useUserStore(s => s.user?.id);
  const [rows, setRows] = useState<MergeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!userId) { setLoading(false); return; }
    setLoading(true);
    try {
      const data = await fetchGraphQL<{ clientMatchCandidates: MergeRow[] }>(
        `query MergedBuyers($userId: Int!) {
          clientMatchCandidates(userId: $userId, queue: "merged") {
            id existingClientId createdAt existing { name status } incoming { name status }
          }
        }`, { userId },
      );
      setRows(data.clientMatchCandidates);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load merged buyers'); }
    finally { setLoading(false); }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);
  const unmerge = async (row: MergeRow) => {
    if (!userId || busyId || !window.confirm('Unmerge these buyers and restore the original record and linked history?')) return;
    setBusyId(row.id); setError('');
    try {
      await fetchGraphQL<{ undoClientMatch: boolean }>(
        `mutation UnmergeBuyer($userId: Int!, $id: String!) { undoClientMatch(userId: $userId, id: $id) }`,
        { userId, id: row.id },
      );
      await load();
      onUnmerged();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not unmerge buyers'); }
    finally { setBusyId(null); }
  };
  return <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4" onMouseDown={e => { if (e.target === e.currentTarget && !busyId) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="merged-buyers-title"
      className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#e6e6e6] bg-white text-gray-900 shadow-xl">
      <header className="flex shrink-0 items-center justify-between border-b border-[#e6e6e6] p-4">
        <h2 id="merged-buyers-title" className="flex items-center gap-2 text-lg font-bold text-gray-900"><History className="h-5 w-5 text-[#0a61d7]" /> Merged Buyers</h2>
        <button type="button" onClick={onClose} disabled={Boolean(busyId)} aria-label="Close" className="rounded-lg p-2 hover:bg-gray-100"><X className="h-5 w-5" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {error && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {loading ? <p className="flex items-center gap-2 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading merged buyers…</p>
          : rows.length === 0 ? <p className="py-8 text-center text-sm text-gray-500">No merged buyers yet.</p>
          : <div className="overflow-x-auto rounded-lg"><table className="min-w-full whitespace-nowrap text-left text-xs">
            <thead className="whitespace-nowrap bg-gray-100 text-gray-500"><tr>
              <th className="px-4 py-3 font-medium uppercase">Merged buyer</th><th className="p-3">Surviving Buyer ID</th><th className="p-3">Original buyer</th><th className="p-3">Merged date</th><th className="px-4 py-3 text-center font-medium uppercase">Action</th>
            </tr></thead>
            <tbody className="bg-white">{rows.map(row => <tr key={row.id} className="border-b border-[#e6e6e6] transition-colors hover:bg-gray-50">
              <td className="px-4 py-3 font-semibold text-[#0a61d7]">{row.incoming.name || row.existing.name || '—'}</td>
              <td className="px-4 py-3 text-gray-900">{row.existingClientId}</td>
              <td className="p-3 text-gray-700">{row.existing.name || '—'}</td>
              <td className="px-4 py-3 text-gray-600">{new Date(row.createdAt).toLocaleDateString()}</td>
              <td className="px-4 py-3 text-center"><button type="button" disabled={Boolean(busyId)} onClick={() => void unmerge(row)}
                className="inline-flex items-center justify-center gap-2 rounded-lg p-2 text-[#0a61d7] transition-colors hover:bg-blue-50 disabled:opacity-50">
                {busyId === row.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Unmerge
              </button></td>
            </tr>)}</tbody>
          </table></div>}
      </div>
      <footer className="flex shrink-0 justify-end border-t border-[#e6e6e6] bg-white p-4">
        <button type="button" onClick={onClose} disabled={Boolean(busyId)} className="rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-semibold text-gray-900 hover:bg-gray-50">Close</button>
      </footer>
    </section>
  </div>;
}
