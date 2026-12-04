/** Balanced JSON object end, or -1 when the object is truncated / unclosed. */
export function jsonObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function keyPattern(keys: string[]): RegExp {
  return new RegExp(keys.map((key) => `"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).join('|'));
}

/**
 * Remove assistant action JSON (complete or truncated) and markdown fences that dump it.
 * Free models often cut mid-object; those blobs must never reach the chat UI.
 */
export function stripAssistantActionJson(reply: string, keys: string[]): string {
  if (!reply || !keys.length) return reply;
  const pattern = keyPattern(keys);
  let text = reply;

  text = text.replace(/```(?:json|JSON)?\s*[\s\S]*?```/g, (block) => (pattern.test(block) ? '' : block));
  text = text.replace(/```(?:json|JSON)?\s*[\s\S]*$/g, (block) => (pattern.test(block) ? '' : block));

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') continue;
    const end = jsonObjectEnd(text, index);
    if (end < 0) {
      if (pattern.test(text.slice(index))) {
        text = text.slice(0, index);
        break;
      }
      continue;
    }
    const slice = text.slice(index, end);
    if (!pattern.test(slice)) continue;
    text = `${text.slice(0, index)}${text.slice(end)}`;
    index -= 1;
  }

  if (pattern.test(text)) {
    const match = pattern.exec(text);
    if (match?.index != null) {
      const brace = text.lastIndexOf('{', match.index);
      if (brace >= 0) text = text.slice(0, brace);
    }
  }

  return text.replace(/\n{3,}/g, '\n\n').trim();
}
