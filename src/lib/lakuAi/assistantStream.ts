import type { AssistantActivity } from '@/lib/lakuAi/aiActivityStatus';

export type AssistantStreamResult = Record<string, unknown>;

/** Reads status lines, then the final result, from the assistant response. */
export async function readAssistantStream(
  response: Response,
  onStatus?: (status: AssistantActivity) => void,
): Promise<AssistantStreamResult> {
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error || 'Request failed');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Request failed');
  const decoder = new TextDecoder();
  let buffer = '';
  let result: AssistantStreamResult | null = null;
  const consume = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const event = JSON.parse(trimmed) as { type?: string; status?: AssistantActivity; error?: string };
    if (event.type === 'status' && event.status) onStatus?.(event.status);
    if (event.type === 'error') throw new Error(event.error || 'Request failed');
    if (event.type === 'result') {
      const { type: _type, ...rest } = event as { type?: string } & AssistantStreamResult;
      result = rest;
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) consume(line);
  }
  if (buffer.trim()) consume(buffer);
  if (!result) throw new Error('Request failed');
  return result;
}

export function assistantEventResponse(
  run: (onStatus: (status: AssistantActivity) => void) => Promise<AssistantStreamResult | { error: string }>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        const outcome = await run((status) => send({ type: 'status', status }));
        if (outcome && typeof outcome.error === 'string' && !('reply' in outcome)) {
          send({ type: 'error', error: outcome.error });
        } else {
          send({ type: 'result', ...outcome });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Request failed';
        send({ type: 'error', error: message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}
