import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AiFunctionCall,
  AiGenerateRequest,
  AiGenerateResult,
  AiPart,
  AiProvider,
  AiProviderError,
} from './ai-provider.interface';

/**
 * Model mặc định khi chưa cấu hình AI_GEMINI_MODEL.
 *
 * Theo trang https://ai.google.dev/gemini-api/docs/deprecations (tra cứu 12/2026):
 * gemini-1.5-* đã tắt từ 29/09/2025; gemini-2.5-flash đã có lịch tắt;
 * gemini-2.5-flash-lite chưa bị deprecate. Luôn kiểm tra lại trang trên khi
 * đổi model và ưu tiên cấu hình qua biến môi trường thay vì sửa code.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-lite';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_ERROR_BODY_LOG = 300;

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<Record<string, unknown>> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
}

@Injectable()
export class GeminiProvider implements AiProvider {
  readonly name = 'gemini';
  private readonly logger = new Logger(GeminiProvider.name);

  constructor(private readonly configService: ConfigService) {}

  get model(): string {
    return (
      this.configService.get<string>('AI_GEMINI_MODEL')?.trim() ||
      DEFAULT_GEMINI_MODEL
    );
  }

  private get apiKey(): string | undefined {
    return (
      this.configService.get<string>('GEMINI_API_KEY')?.trim() || undefined
    );
  }

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  async generate(request: AiGenerateRequest): Promise<AiGenerateResult> {
    const apiKey = this.apiKey;
    if (!apiKey) {
      throw new AiProviderError(
        'GEMINI_API_KEY chưa được cấu hình',
        'NOT_CONFIGURED',
      );
    }

    const model = this.model;
    const body: Record<string, unknown> = {
      contents: request.messages.map((m) => ({
        role: m.role,
        parts: m.parts,
      })),
      generationConfig: {
        ...(request.responseMimeType
          ? { responseMimeType: request.responseMimeType }
          : {}),
        ...(request.temperature !== undefined
          ? { temperature: request.temperature }
          : {}),
        ...(request.maxOutputTokens
          ? { maxOutputTokens: request.maxOutputTokens }
          : {}),
      },
    };
    if (request.system) {
      body.systemInstruction = { parts: [{ text: request.system }] };
    }
    if (request.tools?.length) {
      body.tools = [{ functionDeclarations: request.tools }];
    }

    const controller = new AbortController();
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      // API key đi qua header, không đặt trong URL để tránh lọt vào log/proxy.
      response = await fetch(
        `${GEMINI_BASE_URL}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        },
      );
    } catch (error: unknown) {
      const isAbort = error instanceof Error && error.name === 'AbortError';
      throw new AiProviderError(
        isAbort
          ? `Gemini quá thời gian chờ (${timeoutMs}ms)`
          : 'Không kết nối được Gemini',
        isAbort ? 'TIMEOUT' : 'NETWORK',
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const errorText = (await response.text().catch(() => '')).slice(
        0,
        MAX_ERROR_BODY_LOG,
      );
      this.logger.warn(
        `Gemini HTTP ${response.status} (model=${model}): ${errorText}`,
      );
      throw new AiProviderError(
        `Gemini trả lỗi HTTP ${response.status}`,
        'HTTP_ERROR',
        response.status,
      );
    }

    const data = (await response.json()) as GeminiResponse;
    if (data.promptFeedback?.blockReason) {
      throw new AiProviderError(
        `Gemini từ chối yêu cầu (${data.promptFeedback.blockReason})`,
        'BLOCKED',
      );
    }

    const candidate = data.candidates?.[0];
    const rawParts = candidate?.content?.parts ?? [];
    const parts: AiPart[] = [];
    const functionCalls: AiFunctionCall[] = [];
    const texts: string[] = [];

    for (const raw of rawParts) {
      if (typeof raw.text === 'string') {
        texts.push(raw.text);
        parts.push({ text: raw.text });
      } else if (raw.functionCall && typeof raw.functionCall === 'object') {
        const fc = raw.functionCall as { name?: unknown; args?: unknown };
        if (typeof fc.name === 'string') {
          const call: AiFunctionCall = {
            name: fc.name,
            args:
              fc.args && typeof fc.args === 'object'
                ? (fc.args as Record<string, unknown>)
                : {},
          };
          functionCalls.push(call);
          parts.push({ functionCall: call });
        }
      }
    }

    if (parts.length === 0) {
      throw new AiProviderError(
        `Gemini không trả nội dung (finishReason=${candidate?.finishReason ?? 'UNKNOWN'})`,
        'EMPTY_RESPONSE',
      );
    }

    return {
      provider: this.name,
      model,
      text: texts.join(''),
      functionCalls,
      parts,
      usage: {
        inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
      },
      finishReason: candidate?.finishReason,
    };
  }
}
