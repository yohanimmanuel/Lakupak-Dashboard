import { fetchGraphQL } from '@/lib/graphqlClient';
import { mergeStockLevels, type SalesOrderLine, type SalesStockLevel } from '@/lib/sales/orderPieces';

export type OrderStat = {
  orderDate: string;
  totalAmount: number;
  unitsSold: number;
  itemCount: number;
  stockLevels: SalesStockLevel[];
};

export type AgentOrder = OrderStat & {
  orderId: string;
  storeName: string;
  orderStatus: string;
  lines: SalesOrderLine[];
};

export type PeriodPieceTotal = {
  achieved: number;
  unitsSold: number;
  itemCount: number;
  stockLevels: SalesStockLevel[];
};

const MONTH_ALIASES: Record<string, number> = {
  january: 0, januari: 0,
  february: 1, februari: 1,
  march: 2, maret: 2,
  april: 3,
  may: 4, mei: 4,
  june: 5, juni: 5,
  july: 6, juli: 6,
  august: 7, agustus: 7,
  september: 8,
  october: 9, oktober: 9,
  november: 10,
  december: 11, desember: 11,
};

export function parsePeriod(period: string): { month: number; year: number } | null {
  const text = period.trim().toLowerCase();
  if (!text) return null;
  const month = Object.entries(MONTH_ALIASES).find(([name]) => text.includes(name))?.[1];
  if (month == null) return null;
  const yearMatch = text.match(/\b(20\d{2})\b/);
  return { month, year: yearMatch ? Number(yearMatch[1]) : new Date().getFullYear() };
}

export function totalsForPeriod(period: string, orders: OrderStat[]): PeriodPieceTotal {
  const parsed = parsePeriod(period);
  const empty: PeriodPieceTotal = { achieved: 0, unitsSold: 0, itemCount: 0, stockLevels: [] };
  if (!parsed) return empty;
  const matched = orders.filter((order) => {
    const date = new Date(order.orderDate);
    return !Number.isNaN(date.getTime()) && date.getFullYear() === parsed.year && date.getMonth() === parsed.month;
  });
  return {
    achieved: matched.reduce((sum, order) => sum + (order.totalAmount || 0), 0),
    unitsSold: matched.reduce((sum, order) => sum + (order.unitsSold || 0), 0),
    itemCount: matched.reduce((sum, order) => sum + (order.itemCount || 0), 0),
    stockLevels: mergeStockLevels(matched.map((order) => order.stockLevels || [])),
  };
}

export function sumTargetProgress(
  targets: Array<{ period: string; goal: number }>,
  orders: OrderStat[],
) {
  return targets.reduce(
    (totals, target) => {
      const row = totalsForPeriod(target.period, orders);
      return {
        goal: totals.goal + (target.goal || 0),
        achieved: totals.achieved + row.achieved,
        unitsSold: totals.unitsSold + row.unitsSold,
      };
    },
    { goal: 0, achieved: 0, unitsSold: 0 },
  );
}

const AGENT_ORDERS_QUERY = `
  query AgentOrders($userId: Int!, $agentId: String!, $page: Int, $limit: Int) {
    salesAgentOrders(userId: $userId, agentId: $agentId, page: $page, limit: $limit) {
      nodes {
        orderId
        storeName
        orderStatus
        orderDate
        totalAmount
        unitsSold
        itemCount
        stockLevels {
          packageType
          packageQuantity
          piecesPerPackage
          pieces
        }
        lines {
          id
          productName
          productSku
          variantName
          image
          packageType
          packageQuantity
          piecesPerPackage
          pieces
          freePieces
          subtotal
        }
      }
      pagination { totalPages }
    }
  }
`;

export async function loadAgentOrders(userId: number, agentId: string): Promise<AgentOrder[]> {
  const collected: AgentOrder[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const data = await fetchGraphQL<{
      salesAgentOrders: {
        nodes: AgentOrder[];
        pagination: { totalPages?: number };
      };
    }>(AGENT_ORDERS_QUERY, { userId, agentId, page, limit: 100 });
    collected.push(
      ...(data.salesAgentOrders?.nodes ?? []).map((order) => ({
        ...order,
        itemCount: order.itemCount ?? 0,
        stockLevels: order.stockLevels ?? [],
        lines: order.lines ?? [],
      })),
    );
    totalPages = Math.max(1, data.salesAgentOrders?.pagination?.totalPages ?? 1);
    page += 1;
  } while (page <= totalPages && page <= 20);
  return collected;
}
