/**
 * SEC-02 (phát hiện 17/12/2026): quyết định chấp nhận webhook kênh bán.
 * Trước đây webhook public bỏ qua xác thực khi thiếu chữ ký hoặc gửi chuỗi sandbox,
 * và dùng secret mặc định viết cứng trong code. Giờ fail-closed:
 * - thiếu chữ ký -> 401;
 * - chuỗi sandbox chỉ dùng được ngoài production (trình giả lập khi dev/test);
 * - chưa cấu hình SALES_CHANNEL_WEBHOOK_SECRET -> 503;
 * - chữ ký sai -> 401 ở mọi môi trường.
 */
export const SANDBOX_WEBHOOK_SIGNATURE = 'sandbox_test_signature';

export type WebhookSignatureDecision =
  | { ok: true; mode: 'sandbox' | 'verified' }
  | { ok: false; status: 401 | 503; message: string };

export function checkChannelWebhookSignature(input: {
  signature?: string;
  rawBody: string;
  secret?: string;
  production: boolean;
  verify: (rawBody: string, signature: string, secret: string) => boolean;
}): WebhookSignatureDecision {
  const signature = input.signature?.trim();
  if (!signature) {
    return { ok: false, status: 401, message: 'Thiếu chữ ký webhook' };
  }

  if (signature === SANDBOX_WEBHOOK_SIGNATURE) {
    return input.production
      ? {
          ok: false,
          status: 401,
          message: 'Chữ ký sandbox không được chấp nhận trên production',
        }
      : { ok: true, mode: 'sandbox' };
  }

  const secret = input.secret?.trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      message: 'Webhook kênh bán chưa được cấu hình khóa xác thực',
    };
  }

  return input.verify(input.rawBody, signature, secret)
    ? { ok: true, mode: 'verified' }
    : { ok: false, status: 401, message: 'Chữ ký webhook không hợp lệ' };
}
