type RlsDiagSnapshot = {
  queries: number;
  gucBinds: number;
  transactions: number;
  txTimeMs: number;
  poolWaitMs: number;
};

const snapshot: RlsDiagSnapshot = {
  queries: 0,
  gucBinds: 0,
  transactions: 0,
  txTimeMs: 0,
  poolWaitMs: 0,
};

let lastLogAt = 0;

export function isRlsDiagnosticsEnabled(): boolean {
  return process.env.DB_RLS_DIAGNOSTICS === 'true';
}

export function recordRlsQuery(): void {
  if (!isRlsDiagnosticsEnabled()) return;
  snapshot.queries += 1;
  maybeLogRlsDiagnostics();
}

export function recordRlsGucBind(): void {
  if (!isRlsDiagnosticsEnabled()) return;
  snapshot.gucBinds += 1;
}

export function recordRlsTransaction(txTimeMs: number, poolWaitMs: number): void {
  if (!isRlsDiagnosticsEnabled()) return;
  snapshot.transactions += 1;
  snapshot.txTimeMs += txTimeMs;
  snapshot.poolWaitMs += poolWaitMs;
}

export function getRlsDiagnosticsSnapshot(): RlsDiagSnapshot {
  return { ...snapshot };
}

function maybeLogRlsDiagnostics(): void {
  const now = Date.now();
  if (now - lastLogAt < 15_000) return;
  lastLogAt = now;
  console.info('[RLS_DIAG]', getRlsDiagnosticsSnapshot());
}
