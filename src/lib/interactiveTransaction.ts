import { withDbRlsTransaction, type Prisma } from '@/lib/db';

/**
 * Interactive transactions for catalog / order writes.
 * Under laku_app this SET LOCALs RLS GUCs once on the same transaction as the
 * work — never wrap an outer RLS TX around prisma.$transaction (pool deadlock).
 */
export const INTERACTIVE_TRANSACTION = {
  maxWait: 20_000,
  // laku_app + RLS policy checks make order create/edit slower than postgres/dev.
  timeout: 120_000,
} as const;

export function runInteractiveTransaction<T>(
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { maxWait?: number; timeout?: number },
): Promise<T> {
  return withDbRlsTransaction(run, {
    maxWait: options?.maxWait ?? INTERACTIVE_TRANSACTION.maxWait,
    timeout: options?.timeout ?? INTERACTIVE_TRANSACTION.timeout,
  });
}
