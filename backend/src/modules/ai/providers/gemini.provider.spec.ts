import { ConfigService } from '@nestjs/config';
import { AiProviderError } from './ai-provider.interface';
import { DEFAULT_GEMINI_MODEL, GeminiProvider } from './gemini.provider';

const config = (values: Record<string, string | undefined>) =>
  ({ get: jest.fn((key: string) => values[key]) }) as unknown as ConfigService;

describe('GeminiProvider', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('is not configured without GEMINI_API_KEY and refuses to call', async () => {
    const provider = new GeminiProvider(config({}));
    expect(provider.isConfigured()).toBe(false);
    await expect(
      provider.generate({
        messages: [{ role: 'user', parts: [{ text: 'hi' }] }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });

  it('uses the configured model, falling back to a non-deprecated default (never gemini-1.5)', () => {
    expect(new GeminiProvider(config({})).model).toBe(DEFAULT_GEMINI_MODEL);
    expect(DEFAULT_GEMINI_MODEL).not.toMatch(/1\.5/);
    expect(
      new GeminiProvider(config({ AI_GEMINI_MODEL: 'gemini-x' })).model,
    ).toBe('gemini-x');
  });

  it('sends the API key in a header, never in the URL, and parses text + function calls + usage', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { text: 'Đang tra cứu' },
                {
                  functionCall: {
                    name: 'get_revenue_summary',
                    args: { channel: 'ALL' },
                  },
                },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30 },
      }),
    });
    global.fetch = fetchMock;
    const provider = new GeminiProvider(
      config({ GEMINI_API_KEY: 'secret-key' }),
    );

    const result = await provider.generate({
      system: 'sys',
      messages: [{ role: 'user', parts: [{ text: 'doanh thu?' }] }],
      tools: [
        {
          name: 'get_revenue_summary',
          description: 'd',
          parameters: { type: 'object', properties: {} },
        },
      ],
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain('secret-key');
    expect(url).not.toContain('key=');
    expect(init.headers['x-goog-api-key']).toBe('secret-key');
    const body = JSON.parse(init.body);
    expect(body.systemInstruction.parts[0].text).toBe('sys');
    expect(body.tools[0].functionDeclarations[0].name).toBe(
      'get_revenue_summary',
    );

    expect(result.text).toBe('Đang tra cứu');
    expect(result.functionCalls).toEqual([
      { name: 'get_revenue_summary', args: { channel: 'ALL' } },
    ]);
    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 30 });
  });

  it('maps HTTP errors to AiProviderError without leaking the key', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => 'model not found',
    });
    const provider = new GeminiProvider(
      config({ GEMINI_API_KEY: 'secret-key' }),
    );

    const error = await provider
      .generate({ messages: [{ role: 'user', parts: [{ text: 'x' }] }] })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).code).toBe('HTTP_ERROR');
    expect((error as AiProviderError).message).not.toContain('secret-key');
  });

  it('maps aborts to TIMEOUT and blocked prompts to BLOCKED', async () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    global.fetch = jest.fn().mockRejectedValue(abort);
    const provider = new GeminiProvider(config({ GEMINI_API_KEY: 'k' }));
    await expect(
      provider.generate({
        messages: [{ role: 'user', parts: [{ text: 'x' }] }],
      }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ promptFeedback: { blockReason: 'SAFETY' } }),
    });
    await expect(
      provider.generate({
        messages: [{ role: 'user', parts: [{ text: 'x' }] }],
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
  });

  it('rejects empty candidates', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [] } }] }),
    });
    const provider = new GeminiProvider(config({ GEMINI_API_KEY: 'k' }));
    await expect(
      provider.generate({
        messages: [{ role: 'user', parts: [{ text: 'x' }] }],
      }),
    ).rejects.toMatchObject({ code: 'EMPTY_RESPONSE' });
  });
});
