import {
  sanitizeSalesAgentFill,
  sanitizeSalesTeamFill,
  type SalesAgentFormFill,
  type SalesTeamFormFill,
} from '@/lib/lakuAi/salesFormFill';

const AGENT_KEY = 'laku-ai-sales-agent-fill';
const TEAM_KEY = 'laku-ai-sales-team-fill';

export const PENDING_SALES_AGENT_FILL_EVENT = 'laku-ai-sales-agent-fill';
export const PENDING_SALES_TEAM_FILL_EVENT = 'laku-ai-sales-team-fill';

function readJson(key: string): unknown {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writePendingSalesAgentFill(fill: SalesAgentFormFill): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeSalesAgentFill(fill);
  if (!clean) return;
  try {
    window.sessionStorage.setItem(AGENT_KEY, JSON.stringify(clean));
  } catch {
    // The form still opens; a blocked store only skips the fill.
  }
  window.dispatchEvent(new Event(PENDING_SALES_AGENT_FILL_EVENT));
}

export function readPendingSalesAgentFill(): SalesAgentFormFill | null {
  return sanitizeSalesAgentFill(readJson(AGENT_KEY) as Partial<SalesAgentFormFill> | null);
}

export function takePendingSalesAgentFill(): SalesAgentFormFill | null {
  const fill = readPendingSalesAgentFill();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(AGENT_KEY);
    } catch {
      // ignore
    }
  }
  return fill;
}

export function writePendingSalesTeamFill(fill: SalesTeamFormFill): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeSalesTeamFill(fill);
  if (!clean) return;
  try {
    window.sessionStorage.setItem(TEAM_KEY, JSON.stringify(clean));
  } catch {
    // The team form still opens; a blocked store only skips the fill.
  }
  window.dispatchEvent(new Event(PENDING_SALES_TEAM_FILL_EVENT));
}

export function readPendingSalesTeamFill(): SalesTeamFormFill | null {
  return sanitizeSalesTeamFill(readJson(TEAM_KEY) as Partial<SalesTeamFormFill> | null);
}

export function takePendingSalesTeamFill(): SalesTeamFormFill | null {
  const fill = readPendingSalesTeamFill();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(TEAM_KEY);
    } catch {
      // ignore
    }
  }
  return fill;
}
