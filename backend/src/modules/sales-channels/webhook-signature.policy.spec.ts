/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import * as crypto from 'crypto';
import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  checkChannelWebhookSignature,
  SANDBOX_WEBHOOK_SIGNATURE,
} from './webhook-signature.policy';
import { SalesChannelsController } from './sales-channels.controller';
import { SalesChannelsService } from './sales-channels.service';

const hmac = (body: string, secret: string) =>
  crypto.createHmac('sha256', secret).update(body).digest('hex');

describe('SEC-02: checkChannelWebhookSignature', () => {
  const rawBody = JSON.stringify({ orderId: 'TTS-1' });
  const verify = jest.fn(
    (raw: string, sig: string, secret: string) => hmac(raw, secret) === sig,
  );

  it('thiếu chữ ký -> 401 ở mọi môi trường', () => {
    for (const production of [true, false]) {
      expect(
        checkChannelWebhookSignature({ rawBody, production, verify }),
      ).toEqual(expect.objectContaining({ ok: false, status: 401 }));
    }
  });

  it('chữ ký sandbox: chỉ chấp nhận ngoài production', () => {
    expect(
      checkChannelWebhookSignature({
        signature: SANDBOX_WEBHOOK_SIGNATURE,
        rawBody,
        production: false,
        verify,
      }),
    ).toEqual({ ok: true, mode: 'sandbox' });
    expect(
      checkChannelWebhookSignature({
        signature: SANDBOX_WEBHOOK_SIGNATURE,
        rawBody,
        secret: 'abc',
        production: true,
        verify,
      }),
    ).toEqual(expect.objectContaining({ ok: false, status: 401 }));
  });

  it('chưa cấu hình secret -> 503, không dùng secret mặc định', () => {
    verify.mockClear();
    expect(
      checkChannelWebhookSignature({
        signature: hmac(rawBody, 'truongthanh_tts_default_secret'),
        rawBody,
        secret: '  ',
        production: true,
        verify,
      }),
    ).toEqual(expect.objectContaining({ ok: false, status: 503 }));
    expect(verify).not.toHaveBeenCalled();
  });

  it('chữ ký đúng với secret cấu hình -> chấp nhận; sai -> 401 kể cả khi dev', () => {
    expect(
      checkChannelWebhookSignature({
        signature: hmac(rawBody, 'real-secret'),
        rawBody,
        secret: 'real-secret',
        production: true,
        verify,
      }),
    ).toEqual({ ok: true, mode: 'verified' });
    expect(
      checkChannelWebhookSignature({
        signature: hmac(rawBody, 'other'),
        rawBody,
        secret: 'real-secret',
        production: false,
        verify,
      }),
    ).toEqual(expect.objectContaining({ ok: false, status: 401 }));
  });
});

describe('SEC-02: SalesChannelsController.handleWebhook', () => {
  const ENV_KEYS = [
    'NODE_ENV',
    'RENDER',
    'RENDER_SERVICE_ID',
    'VERCEL',
    'SALES_CHANNEL_WEBHOOK_SECRET',
  ] as const;
  let savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>>;
  let controller: SalesChannelsController;
  let service: { verifySignature: jest.Mock; processWebhook: jest.Mock };

  const dto: any = {
    provider: 'tiktok',
    eventType: 'ORDER_CREATED',
    payload: { orderId: 'TTS-1', items: [] },
  };
  const body = JSON.stringify(dto.payload);

  beforeEach(() => {
    savedEnv = {};
    for (const k of ENV_KEYS) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    service = {
      verifySignature: jest.fn((raw: string, sig: string, secret: string) =>
        SalesChannelsService.prototype.verifySignature.call(
          {},
          raw,
          sig,
          secret,
        ),
      ),
      processWebhook: jest.fn().mockResolvedValue({ status: 'PROCESSED' }),
    };
    controller = new SalesChannelsController(service as any);
  });

  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('production, không chữ ký -> 401 và không tạo đơn', async () => {
    process.env.NODE_ENV = 'production';
    process.env.SALES_CHANNEL_WEBHOOK_SECRET = 'real-secret';

    await expect(
      controller.handleWebhook('tiktok', dto, undefined, undefined),
    ).rejects.toThrow(UnauthorizedException);
    expect(service.processWebhook).not.toHaveBeenCalled();
  });

  it('production, chữ ký sandbox từ trình giả lập -> 401', async () => {
    process.env.RENDER = 'true';
    process.env.SALES_CHANNEL_WEBHOOK_SECRET = 'real-secret';

    await expect(
      controller.handleWebhook(
        'tiktok',
        dto,
        undefined,
        SANDBOX_WEBHOOK_SIGNATURE,
      ),
    ).rejects.toThrow(UnauthorizedException);
    expect(service.processWebhook).not.toHaveBeenCalled();
  });

  it('production, chưa cấu hình secret -> 503', async () => {
    process.env.NODE_ENV = 'production';

    await expect(
      controller.handleWebhook(
        'tiktok',
        dto,
        undefined,
        hmac(body, 'truongthanh_tts_default_secret'),
      ),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(service.processWebhook).not.toHaveBeenCalled();
  });

  it('production, chữ ký HMAC đúng -> xử lý webhook', async () => {
    process.env.NODE_ENV = 'production';
    process.env.SALES_CHANNEL_WEBHOOK_SECRET = 'real-secret';

    await controller.handleWebhook(
      'tiktok',
      dto,
      undefined,
      hmac(body, 'real-secret'),
    );
    expect(service.processWebhook).toHaveBeenCalledWith(dto);
  });

  it('dev/test, chữ ký sandbox -> vẫn dùng được trình giả lập', async () => {
    process.env.NODE_ENV = 'development';

    await controller.handleWebhook(
      'tiktok',
      dto,
      undefined,
      SANDBOX_WEBHOOK_SIGNATURE,
    );
    expect(service.processWebhook).toHaveBeenCalledWith(dto);
  });

  it('dev/test, chữ ký sai -> 401 (trước đây chỉ chặn ở production)', async () => {
    process.env.NODE_ENV = 'development';
    process.env.SALES_CHANNEL_WEBHOOK_SECRET = 'real-secret';

    await expect(
      controller.handleWebhook('tiktok', dto, undefined, 'forged'),
    ).rejects.toThrow(UnauthorizedException);
    expect(service.processWebhook).not.toHaveBeenCalled();
  });
});
