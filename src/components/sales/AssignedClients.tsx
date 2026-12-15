'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Search, Check, Users } from 'lucide-react';
import { SalesAgent } from './TeamList';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import OfferPickerPagination, { usePagedSlice } from '@/components/offersincentivesdisc/OfferPickerPagination';

type BuyerOption = {
  buyerId: string;
  storeName: string;
  owner: string;
};

interface AssignedClientsProps {
  formData: Partial<SalesAgent>;
  onFormChange: (updates: Partial<SalesAgent>) => void;
  onTabCompletion: (tabId: 'clients', isComplete: boolean) => void;
  mode: 'create' | 'edit';
}

const BUYERS_QUERY = `
  query AssignedClientsBuyers($userId: Int!, $page: Int, $limit: Int) {
    buyers(userId: $userId, page: $page, limit: $limit) {
      nodes { buyerId storeName owner }
      pagination { totalPages }
    }
  }
`;

function matchesBuyerSearch(value: string, query: string): boolean {
  const words = (text: string) =>
    text.toLocaleLowerCase().trim().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const queryWords = words(query);
  if (!queryWords.length) return true;
  const valueWords = words(value);
  // Match consecutive words by prefix, including queries containing spaces.
  return valueWords.some((_, start) =>
    queryWords.every((queryWord, index) =>
      valueWords[start + index]?.startsWith(queryWord),
    ),
  );
}

export default function AssignedClients({
  formData,
  onFormChange,
  onTabCompletion,
}: AssignedClientsProps) {
  const { tAssignedClients } = useSalesTranslations();
  const user = useUserStore((state) => state.user);

  const [buyers, setBuyers] = useState<BuyerOption[]>([]);
  const [loadingBuyers, setLoadingBuyers] = useState(true);
  const [search, setSearch] = useState('');
  const [pickerPage, setPickerPage] = useState(1);

  const selectedIds = useMemo(
    () => formData.assignedBuyerIds ?? formData.assignedClients?.map((c) => c.buyerId) ?? [],
    [formData.assignedBuyerIds, formData.assignedClients],
  );

  useEffect(() => {
    onTabCompletion('clients', true);
  }, [onTabCompletion]);

  useEffect(() => {
    if (!user?.id) {
      setBuyers([]);
      setLoadingBuyers(false);
      return;
    }

    let cancelled = false;
    const loadBuyers = async () => {
      setLoadingBuyers(true);
      try {
        const all: BuyerOption[] = [];
        let page = 1;
        let totalPages = 1;
        do {
          const data = await fetchGraphQL<{
            buyers: { nodes: BuyerOption[]; pagination: { totalPages?: number } };
          }>(BUYERS_QUERY, { userId: user.id, page, limit: 100 });
          all.push(...(data.buyers?.nodes ?? []));
          totalPages = Math.max(1, data.buyers?.pagination?.totalPages ?? 1);
          page += 1;
        } while (page <= totalPages);
        if (!cancelled) setBuyers(all);
      } catch {
        if (!cancelled) setBuyers([]);
      } finally {
        if (!cancelled) setLoadingBuyers(false);
      }
    };

    void loadBuyers();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const filteredBuyers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const seenBuyerIds = new Set<string>();
    const uniqueBuyers = buyers.filter((buyer) => {
      const key = buyer.buyerId.trim().toLocaleLowerCase();
      if (!key || seenBuyerIds.has(key)) return false;
      seenBuyerIds.add(key);
      return true;
    });
    const matching = q
      ? uniqueBuyers.filter((b) =>
          matchesBuyerSearch(b.storeName ?? '', q) ||
          matchesBuyerSearch(b.owner ?? '', q) ||
          matchesBuyerSearch(b.buyerId ?? '', q),
        )
      : uniqueBuyers;
    const selected = new Set(selectedIds.map((id) => id.trim().toLocaleLowerCase()));
    // Keep selected buyers first and sort them alphabetically before pagination.
    const byStoreName = (a: BuyerOption, b: BuyerOption) =>
      (a.storeName ?? '').localeCompare(b.storeName ?? '', undefined, { sensitivity: 'base', numeric: true }) ||
      a.buyerId.localeCompare(b.buyerId);
    return [
      ...matching.filter((b) => selected.has(b.buyerId.trim().toLocaleLowerCase())).sort(byStoreName),
      ...matching.filter((b) => !selected.has(b.buyerId.trim().toLocaleLowerCase())),
    ];
  }, [buyers, search, selectedIds]);

  useEffect(() => {
    setPickerPage(1);
  }, [search]);

  const { paged, total, totalPages, safePage, fromRow, toRow } = usePagedSlice(
    filteredBuyers,
    pickerPage,
  );

  useEffect(() => {
    if (pickerPage !== safePage) setPickerPage(safePage);
  }, [pickerPage, safePage]);

  const toggleBuyer = (buyer: BuyerOption) => {
    setPickerPage(1);
    const isSelected = selectedIds.includes(buyer.buyerId);
    const nextIds = isSelected
      ? selectedIds.filter((id) => id !== buyer.buyerId)
      : [...selectedIds, buyer.buyerId];

    const existingClients = formData.assignedClients ?? [];
    const without = existingClients.filter((c) => c.buyerId !== buyer.buyerId);
    const nextClients = isSelected
      ? without
      : [
          ...without,
          {
            buyerId: buyer.buyerId,
            storeName: buyer.storeName,
            owner: buyer.owner,
          },
        ];

    onFormChange({
      assignedBuyerIds: nextIds,
      assignedClients: nextClients,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-gray-900 mb-1">
          {tAssignedClients('title')}
        </h3>
        <p className="text-sm text-gray-500">{tAssignedClients('subtitle')}</p>
      </div>

      {selectedIds.length > 0 && (
        <p className="text-sm text-gray-600">
          {tAssignedClients('selectedCount', { count: String(selectedIds.length) })}
        </p>
      )}

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tAssignedClients('search')}
          className="w-full pl-10 pr-4 py-2 text-xs text-black border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] bg-white"
        />
      </div>

      {loadingBuyers ? (
        <p className="text-sm text-gray-500">{tAssignedClients('loadingBuyers')}</p>
      ) : filteredBuyers.length === 0 ? (
        <div className="bg-white rounded-lg border border-gray-200 p-8 text-center">
          <Users className="w-12 h-12 text-gray-400 mx-auto mb-4" />
          <p className="text-sm text-gray-500">{tAssignedClients('noClients')}</p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-[#e6e6e6]">
            <table className="min-w-full text-xs">
              <thead className="bg-gray-100 text-gray-500 whitespace-nowrap">
                <tr>
                  <th className="py-3 px-4 font-medium uppercase w-10" />
                  <th className="py-3 px-4 font-medium uppercase text-left">
                    {tAssignedClients('store')}
                  </th>
                  <th className="py-3 px-4 font-medium uppercase text-left">
                    {tAssignedClients('owner')}
                  </th>
                  <th className="py-3 px-4 font-medium uppercase text-left">
                    {tAssignedClients('buyerId')}
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white">
                {paged.map((b) => {
                  const selected = selectedIds.includes(b.buyerId);
                  return (
                    <tr
                      key={b.buyerId}
                      onClick={() => toggleBuyer(b)}
                      className={`border-b cursor-pointer transition ${
                        selected ? 'bg-blue-50' : 'hover:bg-gray-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <span
                          className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center ${
                            selected
                              ? 'bg-green-500 border-green-500'
                              : 'bg-white border-gray-300'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3 text-white" />}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-black">{b.storeName}</td>
                      <td className="py-3 px-4 text-gray-700">{b.owner}</td>
                      <td className="py-3 px-4 text-gray-500">{b.buyerId}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <OfferPickerPagination
            page={safePage}
            totalPages={totalPages}
            total={total}
            showingLabel={tAssignedClients('pagination.showing', {
              from: String(fromRow),
              to: String(toRow),
              total: String(total),
            })}
            onPageChange={setPickerPage}
            previousLabel={tAssignedClients('previousPage')}
            nextLabel={tAssignedClients('nextPage')}
          />
        </>
      )}
    </div>
  );
}
