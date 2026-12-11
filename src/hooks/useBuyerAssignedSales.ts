'use client';

import { useEffect, useState } from 'react';
import { fetchGraphQL } from '@/lib/graphqlClient';

export type AssignedSalesAgent = {
  id: string;
  name: string;
  role: string | null;
  phone: string | null;
  sex: string | null;
  assignedClients: Array<{ buyerId: string }>;
};

const QUERY = `
  query BuyerAssignedSalesAgents($userId: Int!, $page: Int!, $limit: Int!) {
    salesAgents(userId: $userId, page: $page, limit: $limit) {
      nodes {
        id
        name
        role
        phone
        sex
        assignedClients { buyerId }
      }
      pagination { totalPages }
    }
  }
`;

const assignmentCache = new Map<number, AssignedSalesAgent[]>();

/** Read existing sales-agent assignments, never infer them from orders or visits. */
export function useBuyerAssignedSales(userId?: number) {
  const [agents, setAgents] = useState<AssignedSalesAgent[]>(() => userId ? assignmentCache.get(userId) ?? [] : []);
  useEffect(() => {
    let active = true;
    if (!userId) { setAgents([]); return; }
    setAgents(assignmentCache.get(userId) ?? []);
    const load = async () => {
      try {
        const result = await fetchBuyerAssignedSales(userId);
        if (active) setAgents(result);
      } catch {
        if (active && !assignmentCache.has(userId)) setAgents([]);
      }
    };
    void load();
    return () => { active = false; };
  }, [userId]);
  return agents;
}

/** Fetch all pages so the buyer table can load assignments alongside buyers. */
export async function fetchBuyerAssignedSales(userId: number): Promise<AssignedSalesAgent[]> {
  const result: AssignedSalesAgent[] = [];
  for (let page = 1; page <= 100; page++) {
    const data = await fetchGraphQL<{
      salesAgents: { nodes: AssignedSalesAgent[]; pagination: { totalPages: number } };
    }>(QUERY, { userId, page, limit: 100 });
    result.push(...data.salesAgents.nodes);
    if (page >= data.salesAgents.pagination.totalPages) break;
  }
  assignmentCache.set(userId, result);
  return result;
}
