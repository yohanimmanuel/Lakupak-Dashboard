import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatWithOpenRouter } from '@/lib/automations/openrouter';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('OpenRouter structured output compatibility', () => {
  it('retries without schema when a provider rejects structured output', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        json: async () => ({ error: { message: 'response_format json_schema not supported' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: '{"reply":"ok"}' }, finish_reason: 'stop' }],
          model: 'test-model',
        }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const result = await chatWithOpenRouter({
      model: 'test-model',
      messages: [{ role: 'user', content: 'hello' }],
      responseFormat: {
        type: 'json_schema',
        json_schema: {
          name: 'assistant',
          strict: true,
          schema: { type: 'object', properties: { reply: { type: 'string' } } },
        },
      },
    });
    expect(result.content).toBe('{"reply":"ok"}');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
    const second = JSON.parse(fetchMock.mock.calls[1][1].body as string) as Record<string, unknown>;
    expect(first.response_format).toBeDefined();
    expect(second.response_format).toBeUndefined();
  });
});
