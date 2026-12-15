import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AI_PROVIDER,
  AiGenerateRequest,
  AiGenerateResult,
  AiProvider,
  AiProviderError,
} from './providers/ai-provider.interface';
import {
  AiUsageLog,
  AiUsageLogDocument,
  AiUsageStatus,
} from './schemas/ai-usage-log.schema';

export interface AiCallContext {
  /** Định danh tính năng, dùng cho thống kê chi phí theo tính năng. */
  feature: string;
  userId?: string;
  /** Tên công cụ nghiệp vụ đã chạy trong lượt (chỉ để audit). */
  toolCalls?: string[];
}

export interface AiGatewayStatus {
  enabled: boolean;
  configured: boolean;
  provider: string;
  model: string;
  dailyRequestLimitPerUser: number;
  dailyTokenBudget: number;
}

const DEFAULT_DAILY_REQUEST_LIMIT_PER_USER = 100;
const DEFAULT_DAILY_TOKEN_BUDGET = 2_000_000;
const MAX_REQUEST_TIMEOUT_MS = 60_000;

/** Bắt đầu ngày theo giờ Việt Nam (UTC+7), trả về mốc UTC. */
export function startOfVnDay(now = new Date()): Date {
  const vnOffset = 7 * 60 * 60 * 1000;
  const vn = new Date(now.getTime() + vnOffset);
  vn.setUTCHours(0, 0, 0, 0);
  return new Date(vn.getTime() - vnOffset);
}

/**
 * AI Gateway — cổng duy nhất để module nghiệp vụ gọi LLM.
 *
 * Chịu trách nhiệm: bật/tắt toàn cục (AI_ENABLED), hạn mức lượt gọi theo người
 * dùng/ngày, ngân sách token toàn hệ thống/ngày, giới hạn timeout, ghi usage log
 * (không lưu nội dung) và chuẩn hóa lỗi để không lộ chi tiết provider ra client.
 */
@Injectable()
export class AiGatewayService {
  private readonly logger = new Logger(AiGatewayService.name);

  constructor(
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    private readonly configService: ConfigService,
    @InjectModel(AiUsageLog.name)
    private readonly usageModel: Model<AiUsageLogDocument>,
  ) {}

  private get enabled(): boolean {
    const raw = this.configService.get<string | boolean>('AI_ENABLED');
    if (raw === undefined || raw === null || raw === '') return true;
    return raw === true || raw === 'true' || raw === '1';
  }

  private positiveInt(key: string, fallback: number): number {
    const value = Number(this.configService.get(key));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
  }

  private get dailyRequestLimit(): number {
    return this.positiveInt(
      'AI_DAILY_REQUEST_LIMIT_PER_USER',
      DEFAULT_DAILY_REQUEST_LIMIT_PER_USER,
    );
  }

  private get dailyTokenBudget(): number {
    return this.positiveInt(
      'AI_DAILY_TOKEN_BUDGET',
      DEFAULT_DAILY_TOKEN_BUDGET,
    );
  }

  getStatus(): AiGatewayStatus {
    return {
      enabled: this.enabled,
      configured: this.provider.isConfigured(),
      provider: this.provider.name,
      model: this.provider.model,
      dailyRequestLimitPerUser: this.dailyRequestLimit,
      dailyTokenBudget: this.dailyTokenBudget,
    };
  }

  /** AI có thể gọi được không (bật + đã cấu hình). Không kiểm tra hạn mức. */
  isAvailable(): boolean {
    return this.enabled && this.provider.isConfigured();
  }

  /**
   * Kiểm tra hạn mức trước khi bắt đầu một lượt (có thể gồm nhiều lần gọi model).
   * Ném 503 nếu AI tắt/chưa cấu hình, 429 nếu vượt hạn mức.
   */
  async assertCanStart(context: AiCallContext): Promise<void> {
    if (!this.enabled) {
      await this.record(context, AiUsageStatus.REJECTED, 'DISABLED');
      throw new ServiceUnavailableException(
        'Tính năng AI đang tắt (AI_ENABLED=false)',
      );
    }
    if (!this.provider.isConfigured()) {
      await this.record(context, AiUsageStatus.REJECTED, 'NOT_CONFIGURED');
      throw new ServiceUnavailableException(
        'Chưa cấu hình nhà cung cấp AI. Quản trị viên cần thêm GEMINI_API_KEY ở phía server.',
      );
    }

    const since = startOfVnDay();
    if (context.userId && Types.ObjectId.isValid(context.userId)) {
      const used = await this.usageModel.countDocuments({
        user: new Types.ObjectId(context.userId),
        status: AiUsageStatus.SUCCESS,
        createdAt: { $gte: since },
      });
      if (used >= this.dailyRequestLimit) {
        await this.record(context, AiUsageStatus.REJECTED, 'USER_DAILY_LIMIT');
        throw new HttpException(
          `Bạn đã dùng hết ${this.dailyRequestLimit} lượt AI hôm nay. Hạn mức được đặt lại lúc 0h.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const [tokenRow] = await this.usageModel.aggregate<{ total: number }>([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: null,
          total: { $sum: { $add: ['$inputTokens', '$outputTokens'] } },
        },
      },
    ]);
    if ((tokenRow?.total ?? 0) >= this.dailyTokenBudget) {
      await this.record(context, AiUsageStatus.REJECTED, 'DAILY_TOKEN_BUDGET');
      throw new HttpException(
        'Hệ thống đã dùng hết ngân sách AI trong ngày. Vui lòng thử lại vào ngày mai.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * Gọi model một lần. Caller phải gọi assertCanStart() trước mỗi lượt người dùng.
   * Mọi lần gọi (thành công/thất bại) đều được ghi usage log.
   */
  async generate(
    request: AiGenerateRequest,
    context: AiCallContext,
  ): Promise<AiGenerateResult> {
    const startedAt = Date.now();
    const safeRequest: AiGenerateRequest = {
      ...request,
      timeoutMs: Math.min(
        request.timeoutMs ?? MAX_REQUEST_TIMEOUT_MS,
        MAX_REQUEST_TIMEOUT_MS,
      ),
    };

    try {
      const result = await this.provider.generate(safeRequest);
      await this.record(context, AiUsageStatus.SUCCESS, undefined, {
        provider: result.provider,
        aiModel: result.model,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        latencyMs: Date.now() - startedAt,
      });
      return result;
    } catch (error: unknown) {
      const code =
        error instanceof AiProviderError ? error.code : 'UNEXPECTED_ERROR';
      await this.record(context, AiUsageStatus.ERROR, code, {
        latencyMs: Date.now() - startedAt,
      });
      if (!(error instanceof AiProviderError)) {
        this.logger.error(
          `AI provider lỗi không mong đợi (${context.feature}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      throw new ServiceUnavailableException(
        code === 'TIMEOUT'
          ? 'AI phản hồi quá lâu. Vui lòng thử lại.'
          : 'Dịch vụ AI tạm thời không khả dụng. Vui lòng thử lại sau.',
      );
    }
  }

  private async record(
    context: AiCallContext,
    status: AiUsageStatus,
    errorCode?: string,
    extra: Partial<
      Pick<
        AiUsageLog,
        'provider' | 'aiModel' | 'inputTokens' | 'outputTokens' | 'latencyMs'
      >
    > = {},
  ): Promise<void> {
    try {
      await this.usageModel.create({
        feature: context.feature,
        user:
          context.userId && Types.ObjectId.isValid(context.userId)
            ? new Types.ObjectId(context.userId)
            : undefined,
        provider: extra.provider ?? this.provider.name,
        aiModel: extra.aiModel ?? this.provider.model,
        status,
        errorCode,
        inputTokens: extra.inputTokens ?? 0,
        outputTokens: extra.outputTokens ?? 0,
        latencyMs: extra.latencyMs ?? 0,
        toolCalls: context.toolCalls ?? [],
      });
    } catch (error: unknown) {
      // Ghi log thất bại không được làm hỏng nghiệp vụ chính.
      this.logger.warn(
        `Không ghi được AI usage log: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Thống kê sử dụng theo tính năng trong N ngày gần nhất (cho dashboard AI). */
  async getUsageSummary(days = 7) {
    const safeDays = Math.max(1, Math.min(90, Math.floor(days) || 7));
    const since = new Date(
      startOfVnDay().getTime() - (safeDays - 1) * 24 * 60 * 60 * 1000,
    );
    const rows = await this.usageModel.aggregate<{
      _id: { feature: string; status: string };
      calls: number;
      inputTokens: number;
      outputTokens: number;
      avgLatencyMs: number;
    }>([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: { feature: '$feature', status: '$status' },
          calls: { $sum: 1 },
          inputTokens: { $sum: '$inputTokens' },
          outputTokens: { $sum: '$outputTokens' },
          avgLatencyMs: { $avg: '$latencyMs' },
        },
      },
      { $sort: { '_id.feature': 1, '_id.status': 1 } },
    ]);
    return {
      since,
      days: safeDays,
      rows: rows.map((r) => ({
        feature: r._id.feature,
        status: r._id.status,
        calls: r.calls,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        avgLatencyMs: Math.round(r.avgLatencyMs || 0),
      })),
    };
  }
}
