import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiGatewayService } from './ai-gateway.service';
import { AiProvider, AiProviderError } from './providers/ai-provider.interface';
import { AiUsageStatus } from './schemas/ai-usage-log.schema';

const USER_ID = '507f1f77bcf86cd799439011';

function setup(
  options: {
    env?: Record<string, string>;
    configured?: boolean;
    usedToday?: number;
    tokensToday?: number;
  } = {},
) {
  const provider: jest.Mocked<AiProvider> = {
    name: 'fake',
    model: 'fake-model',
    isConfigured: jest.fn().mockReturnValue(options.configured ?? true),
    generate: jest.fn(),
  };
  const env = options.env ?? {};
  const configService = {
    get: jest.fn((key: string) => env[key]),
  } as unknown as ConfigService;
  const usageModel = {
    countDocuments: jest.fn().mockResolvedValue(options.usedToday ?? 0),
    aggregate: jest
      .fn()
      .mockResolvedValue(
        options.tokensToday !== undefined
          ? [{ total: options.tokensToday }]
          : [],
      ),
    create: jest.fn().mockResolvedValue({}),
  };
  const service = new AiGatewayService(
    provider,
    configService,
    usageModel as never,
  );
  return { service, provider, usageModel };
}

describe('AiGatewayService', () => {
  const ctx = { feature: 'copilot.ask', userId: USER_ID };

  it('rejects with 503 and logs REJECTED when AI_ENABLED=false', async () => {
    const { service, usageModel } = setup({ env: { AI_ENABLED: 'false' } });
    await expect(service.assertCanStart(ctx)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(usageModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        status: AiUsageStatus.REJECTED,
        errorCode: 'DISABLED',
      }),
    );
    expect(service.isAvailable()).toBe(false);
  });

  it('rejects with 503 when no provider key is configured', async () => {
    const { service } = setup({ configured: false });
    await expect(service.assertCanStart(ctx)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('enforces the per-user daily request limit with 429', async () => {
    const { service } = setup({
      env: { AI_DAILY_REQUEST_LIMIT_PER_USER: '5' },
      usedToday: 5,
    });
    const error = await service.assertCanStart(ctx).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
  });

  it('enforces the global daily token budget with 429', async () => {
    const { service } = setup({
      env: { AI_DAILY_TOKEN_BUDGET: '1000' },
      tokensToday: 1000,
    });
    const error = await service.assertCanStart(ctx).catch((e: unknown) => e);
    expect((error as HttpException).getStatus()).toBe(429);
  });

  it('passes when under limits', async () => {
    const { service } = setup({ usedToday: 3, tokensToday: 10 });
    await expect(service.assertCanStart(ctx)).resolves.toBeUndefined();
  });

  it('logs token usage on success without storing prompt content', async () => {
    const { service, provider, usageModel } = setup();
    provider.generate.mockResolvedValue({
      provider: 'fake',
      model: 'fake-model',
      text: 'ok',
      functionCalls: [],
      parts: [{ text: 'ok' }],
      usage: { inputTokens: 11, outputTokens: 7 },
    });

    await service.generate(
      { messages: [{ role: 'user', parts: [{ text: 'bí mật kinh doanh' }] }] },
      { ...ctx, toolCalls: ['get_revenue_summary'] },
    );

    const logged = usageModel.create.mock.calls[0][0];
    expect(logged).toMatchObject({
      status: AiUsageStatus.SUCCESS,
      inputTokens: 11,
      outputTokens: 7,
      aiModel: 'fake-model',
      toolCalls: ['get_revenue_summary'],
    });
    expect(JSON.stringify(logged)).not.toContain('bí mật kinh doanh');
  });

  it('caps the provider timeout at 60s', async () => {
    const { service, provider } = setup();
    provider.generate.mockResolvedValue({
      provider: 'fake',
      model: 'm',
      text: 'ok',
      functionCalls: [],
      parts: [],
      usage: { inputTokens: 0, outputTokens: 0 },
    });
    await service.generate({ messages: [], timeoutMs: 999_999 }, ctx);
    expect(provider.generate.mock.calls[0][0].timeoutMs).toBe(60_000);
  });

  it('converts provider errors to a generic 503 and logs ERROR with the code', async () => {
    const { service, provider, usageModel } = setup();
    provider.generate.mockRejectedValue(
      new AiProviderError('Gemini trả lỗi HTTP 500', 'HTTP_ERROR', 500),
    );
    await expect(
      service.generate({ messages: [] }, ctx),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(usageModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        status: AiUsageStatus.ERROR,
        errorCode: 'HTTP_ERROR',
      }),
    );
  });

  it('never fails the business call when the usage log cannot be written', async () => {
    const { service, provider, usageModel } = setup();
    usageModel.create.mockRejectedValue(new Error('db down'));
    provider.generate.mockResolvedValue({
      provider: 'fake',
      model: 'm',
      text: 'ok',
      functionCalls: [],
      parts: [],
      usage: { inputTokens: 0, outputTokens: 0 },
    });
    await expect(
      service.generate({ messages: [] }, ctx),
    ).resolves.toMatchObject({
      text: 'ok',
    });
  });

  it('exposes status without the API key', () => {
    const { service } = setup({ env: { GEMINI_API_KEY: 'secret' } });
    expect(JSON.stringify(service.getStatus())).not.toContain('secret');
  });
});
