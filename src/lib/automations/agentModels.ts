/**
 * Lakupak AI OpenRouter model — set OPENROUTER_MODEL in .env (single source of truth).
 *
 * Stay on free `:free` slugs. Prefer an explicit chat model over `openrouter/free`
 * for Create JSON (the free router often truncates mid-blob):
 * - preferred: `baidu/ernie-5.5-flash-preview:free`
 * - fallbacks: Gemma 4 / Nemotron free, then `openrouter/free`
 * Avoid `scaledown/toolcall:free` (tool-call only; no chat replies).
 */
export const OPENROUTER_MODEL_ENV_KEY = 'OPENROUTER_MODEL';

/** Recommended free OpenRouter slug for Lakupak AI Create + analysis. */
export const RECOMMENDED_OPENROUTER_MODEL = 'baidu/ernie-5.5-flash-preview:free';

/** Alias kept for older imports. */
export const RECOMMENDED_FREE_OPENROUTER_MODEL = RECOMMENDED_OPENROUTER_MODEL;

/** Appended when the primary model is already a free slug. */
export const FREE_OPENROUTER_MODEL_FALLBACKS = [
  'baidu/ernie-5.5-flash-preview:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'openrouter/free',
  'liquid/lfm-3-1.7b:free',
] as const;

function isFreeOpenRouterModel(model: string): boolean {
  return model === 'openrouter/free' || model.endsWith(':free');
}

export const LAKU_AGENT_MODEL_IDS = [
  'gpt',
  'claude',
  'grok',
  'gemini',
  'llama',
  'deepseek',
] as const;

export type LakuAgentModelId = (typeof LAKU_AGENT_MODEL_IDS)[number];

export const DEFAULT_LAKU_AGENT_MODEL: LakuAgentModelId = 'gpt';

/** Public logo paths for each branded model option. */
export const LAKU_AGENT_MODEL_LOGOS: Record<LakuAgentModelId, string> = {
  gpt: '/Modelchatgpt.png',
  claude: '/Modelclaude.png',
  grok: '/Modelgrok.png',
  gemini: '/Modelgemini.png',
  llama: '/Modelmeta.png',
  deepseek: '/Modeldeepseek.png',
};

export function isLakuAgentModelId(value: unknown): value is LakuAgentModelId {
  return typeof value === 'string' && (LAKU_AGENT_MODEL_IDS as readonly string[]).includes(value);
}

export function normalizeLakuAgentModelId(value: unknown): LakuAgentModelId {
  return isLakuAgentModelId(value) ? value : DEFAULT_LAKU_AGENT_MODEL;
}

/**
 * Resolve the OpenRouter model slug from OPENROUTER_MODEL in .env.
 * Ignores stale providerModel values saved on older canvases.
 */
export function resolveLakuAgentProviderModel(_selected: unknown): string {
  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!model) {
    if (typeof window === 'undefined') {
      throw new Error(`${OPENROUTER_MODEL_ENV_KEY} is not set in .env.`);
    }
    return '';
  }
  return model;
}

/** Primary + distinct fallbacks. Free-router extras only apply when primary is already free. */
export function resolveOpenRouterModelCandidates(preferred?: string | null): string[] {
  const primary = (preferred?.trim() || resolveLakuAgentProviderModel(undefined)).trim();
  const extras = (process.env.OPENROUTER_MODEL_FALLBACKS || '')
    .split(',')
    .map((row) => row.trim())
    .filter(Boolean);
  const ordered = isFreeOpenRouterModel(primary)
    ? [primary, ...extras, ...FREE_OPENROUTER_MODEL_FALLBACKS]
    : [primary, ...extras];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const model of ordered) {
    if (!model || seen.has(model)) continue;
    seen.add(model);
    out.push(model);
  }
  return out;
}

export function defaultLakuAgentConfig(note = ''): Record<string, unknown> {
  return {
    note,
    model: DEFAULT_LAKU_AGENT_MODEL,
    providerModel: '',
  };
}
