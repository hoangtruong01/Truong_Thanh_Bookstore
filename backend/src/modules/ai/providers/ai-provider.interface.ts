/**
 * Provider-neutral contract cho Trường Thành AI Engine.
 *
 * Mọi provider (Gemini hôm nay; OpenAI/Claude/Local LLM sau này) phải được
 * bọc sau interface này để AiGatewayService kiểm soát chung: bật/tắt, hạn mức,
 * timeout, usage log. Module nghiệp vụ KHÔNG gọi provider trực tiếp.
 */

export type AiRole = 'user' | 'model';

export interface AiFunctionCall {
  name: string;
  args: Record<string, unknown>;
}

export type AiPart =
  | { text: string }
  | { functionCall: AiFunctionCall }
  | {
      functionResponse: { name: string; response: Record<string, unknown> };
    }
  | { inlineData: { mimeType: string; data: string } };

export interface AiMessage {
  role: AiRole;
  parts: AiPart[];
}

/** JSON-schema rút gọn (OpenAPI subset) cho tham số công cụ. */
export interface AiToolParameterSchema {
  type: 'object';
  properties: Record<
    string,
    {
      type: 'string' | 'integer' | 'number' | 'boolean';
      description?: string;
      enum?: string[];
    }
  >;
  required?: string[];
}

export interface AiToolDeclaration {
  name: string;
  description: string;
  parameters: AiToolParameterSchema;
}

export interface AiGenerateRequest {
  system?: string;
  messages: AiMessage[];
  tools?: AiToolDeclaration[];
  responseMimeType?: 'application/json' | 'text/plain';
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiGenerateResult {
  provider: string;
  model: string;
  text: string;
  functionCalls: AiFunctionCall[];
  /** Nguyên văn parts của lượt model, dùng để nối hội thoại function-calling. */
  parts: AiPart[];
  usage: AiUsage;
  finishReason?: string;
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  isConfigured(): boolean;
  generate(request: AiGenerateRequest): Promise<AiGenerateResult>;
}

/** Lỗi provider đã được chuẩn hóa; message không bao giờ chứa API key. */
export class AiProviderError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'NOT_CONFIGURED'
      | 'TIMEOUT'
      | 'HTTP_ERROR'
      | 'EMPTY_RESPONSE'
      | 'BLOCKED'
      | 'NETWORK',
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');
