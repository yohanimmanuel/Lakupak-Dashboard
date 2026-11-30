import { prisma, type Prisma } from '@/lib/db';

/**
 * Prisma interactive transactions stop at 5 seconds. Catalog and order writes
 * that look up products inside the transaction need longer than that.
 */
export const INTERACTIVE_TRANSACTION = {
  maxWait: 10_000,
  timeout: 20_000,
} as const;

export function runInteractiveTransaction<T>(
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { maxWait?: number; timeout?: number },
): Promise<T> {
  return prisma.$transaction(run, {
    maxWait: options?.maxWait ?? INTERACTIVE_TRANSACTION.maxWait,
    timeout: options?.timeout ?? INTERACTIVE_TRANSACTION.timeout,
  });
}
