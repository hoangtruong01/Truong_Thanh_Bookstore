import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '../../../common/enums';
import { AiToolDeclaration } from '../providers/ai-provider.interface';
import {
  AiActor,
  BusinessTool,
  BusinessToolResult,
} from './business-tool.interface';

const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]{2,63}$/;
const MAX_STRING_ARG_LENGTH = 200;

export function isAdminActor(actor: AiActor): boolean {
  return (
    actor.role === UserRole.SUPER_ADMIN ||
    actor.role === UserRole.ADMIN ||
    actor.role === 'SUPER_ADMIN' ||
    actor.role === 'ADMIN'
  );
}

/** Cùng quy tắc với PermissionsGuard: ADMIN qua hết, STAFF cần ≥1 quyền, còn lại bị chặn. */
export function actorCanUseTool(actor: AiActor, tool: BusinessTool): boolean {
  if (isAdminActor(actor)) return true;
  if (actor.role !== UserRole.STAFF && actor.role !== 'STAFF') return false;
  if (tool.requiredPermissions.length === 0) return false;
  const granted = actor.permissions || [];
  return tool.requiredPermissions.some((p) => granted.includes(p));
}

/**
 * Business Tool Registry — danh sách công cụ nghiệp vụ duy nhất mà AI được gọi.
 *
 * AI không có quyền truy cập database hay API tùy ý: chỉ có thể yêu cầu chạy một
 * công cụ đã đăng ký, với tham số được kiểm tra theo schema khai báo, dưới quyền
 * của chính người dùng đang hỏi.
 */
@Injectable()
export class BusinessToolRegistry {
  private readonly tools = new Map<string, BusinessTool>();

  register(tool: BusinessTool): void {
    const name = tool.declaration.name;
    if (!TOOL_NAME_PATTERN.test(name)) {
      throw new Error(`Tên công cụ AI không hợp lệ: ${name}`);
    }
    if (this.tools.has(name)) {
      throw new Error(`Công cụ AI bị đăng ký trùng: ${name}`);
    }
    if (tool.readOnly !== true) {
      throw new Error(`Chỉ cho phép công cụ chỉ đọc ở giai đoạn này: ${name}`);
    }
    this.tools.set(name, tool);
  }

  listFor(actor: AiActor): BusinessTool[] {
    return [...this.tools.values()].filter((t) => actorCanUseTool(actor, t));
  }

  declarationsFor(actor: AiActor): AiToolDeclaration[] {
    return this.listFor(actor).map((t) => t.declaration);
  }

  async execute(
    name: string,
    rawArgs: unknown,
    actor: AiActor,
  ): Promise<BusinessToolResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new NotFoundException(`Không có công cụ "${name}"`);
    }
    if (!actorCanUseTool(actor, tool)) {
      throw new ForbiddenException(`Bạn không có quyền dùng công cụ "${name}"`);
    }
    const args = this.validateArgs(tool.declaration, rawArgs);
    return tool.execute(args, actor);
  }

  /**
   * Kiểm tra tham số theo schema khai báo: loại bỏ trường lạ, ép kiểu an toàn,
   * kiểm tra enum/required/độ dài. Tham số do LLM sinh ra luôn bị coi là không tin cậy.
   */
  validateArgs(
    declaration: AiToolDeclaration,
    rawArgs: unknown,
  ): Record<string, unknown> {
    const input =
      rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : {};
    const { properties, required = [] } = declaration.parameters;
    const output: Record<string, unknown> = {};

    for (const [key, spec] of Object.entries(properties)) {
      const value = input[key];
      if (value === undefined || value === null || value === '') {
        if (required.includes(key)) {
          throw new BadRequestException(`Thiếu tham số bắt buộc "${key}"`);
        }
        continue;
      }

      switch (spec.type) {
        case 'string': {
          if (typeof value !== 'string' && typeof value !== 'number') {
            throw new BadRequestException(`Tham số "${key}" phải là chuỗi`);
          }
          const str = String(value).trim();
          if (str.length > MAX_STRING_ARG_LENGTH) {
            throw new BadRequestException(`Tham số "${key}" quá dài`);
          }
          if (spec.enum && !spec.enum.includes(str)) {
            throw new BadRequestException(
              `Tham số "${key}" phải thuộc: ${spec.enum.join(', ')}`,
            );
          }
          output[key] = str;
          break;
        }
        case 'integer':
        case 'number': {
          const num = typeof value === 'number' ? value : Number(value);
          if (!Number.isFinite(num)) {
            throw new BadRequestException(`Tham số "${key}" phải là số`);
          }
          output[key] = spec.type === 'integer' ? Math.trunc(num) : num;
          break;
        }
        case 'boolean': {
          if (typeof value === 'boolean') output[key] = value;
          else if (value === 'true' || value === 'false')
            output[key] = value === 'true';
          else
            throw new BadRequestException(
              `Tham số "${key}" phải là true/false`,
            );
          break;
        }
      }
    }
    return output;
  }
}
