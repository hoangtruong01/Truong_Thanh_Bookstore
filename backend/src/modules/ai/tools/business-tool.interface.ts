import { StaffPermission } from '../../../common/enums';
import { AiToolDeclaration } from '../providers/ai-provider.interface';

/** Người dùng đã xác thực, lấy từ JWT (request.user). */
export interface AiActor {
  id?: string;
  role?: string;
  permissions?: string[];
}

/**
 * Kết quả chuẩn của một công cụ nghiệp vụ.
 * Mọi con số AI được phép nêu phải nằm trong `data`, kèm nguồn, kỳ dữ liệu,
 * định nghĩa chỉ tiêu và giới hạn — để UI hiển thị "nguồn" bên cạnh câu trả lời.
 */
export interface BusinessToolResult {
  tool: string;
  /** Tham số đã chuẩn hóa thực sự được dùng để truy vấn. */
  params: Record<string, unknown>;
  /** Service/endpoint gốc sinh ra số liệu (để truy vết). */
  source: string;
  period?: { start: string; end: string; timezone: string };
  /** Định nghĩa chỉ tiêu theo đúng logic backend hiện tại. */
  definitions: Record<string, string>;
  /** Giới hạn dữ liệu đã biết, AI bắt buộc truyền đạt khi liên quan. */
  limitations: string[];
  data: unknown;
}

export interface BusinessTool {
  declaration: AiToolDeclaration;
  /**
   * STAFF phải có ít nhất một quyền trong danh sách. ADMIN/SUPER_ADMIN luôn qua
   * (cùng quy tắc với PermissionsGuard). Danh sách rỗng = chỉ ADMIN trở lên.
   */
  requiredPermissions: StaffPermission[];
  /** Chỉ đọc. Công cụ ghi dữ liệu chưa được phép đăng ký ở giai đoạn này. */
  readonly readOnly: true;
  execute(
    args: Record<string, unknown>,
    actor: AiActor,
  ): Promise<BusinessToolResult>;
}
