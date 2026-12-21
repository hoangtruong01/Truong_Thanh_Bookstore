import { ConflictException, ServiceUnavailableException } from '@nestjs/common';

const STANDALONE_TX_PATTERN =
  /Transaction numbers are only allowed|replica set|mongos|retryable writes|retryWrites|standalone/i;

/**
 * Returns true when MongoDB rejected a multi-document transaction because the
 * connected server is a standalone instance instead of a replica set / mongos.
 */
export function isTransactionUnsupportedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return STANDALONE_TX_PATTERN.test(message);
}

/**
 * Re-throws a standardized 503 ServiceUnavailableException when a MongoDB
 * transaction fails due to standalone topology, instead of leaking a 500.
 */
export function rethrowIfTransactionUnsupported(
  error: unknown,
  operationName = 'Giao dịch dữ liệu',
): void {
  if (isTransactionUnsupportedError(error)) {
    throw new ServiceUnavailableException(
      `${operationName} yêu cầu MongoDB replica set để bảo đảm toàn vẹn dữ liệu`,
    );
  }
}

/**
 * True khi MongoDB hủy transaction vì xung đột ghi đồng thời (WriteConflict, code 112)
 * hoặc gắn nhãn TransientTransactionError — có thể thử lại an toàn.
 */
export function isTransientWriteConflict(error: unknown): boolean {
  const e = error as {
    code?: number;
    codeName?: string;
    errorLabels?: string[];
    hasErrorLabel?: (label: string) => boolean;
  } | null;
  if (!e || typeof e !== 'object') return false;
  if (e.code === 112 || e.codeName === 'WriteConflict') return true;
  if (typeof e.hasErrorLabel === 'function') {
    return e.hasErrorLabel('TransientTransactionError');
  }
  return Array.isArray(e.errorLabels)
    ? e.errorLabels.includes('TransientTransactionError')
    : false;
}

/**
 * Đổi lỗi xung đột ghi đồng thời thành 409 (thay vì 500) để client biết có thể thử lại.
 * Dữ liệu không bị ghi dở vì transaction đã bị hủy.
 */
export function rethrowIfWriteConflict(
  error: unknown,
  operationName = 'Giao dịch dữ liệu',
): void {
  if (isTransientWriteConflict(error)) {
    throw new ConflictException(
      `${operationName} đang bị thao tác khác cập nhật cùng lúc. Vui lòng thử lại.`,
    );
  }
}

/**
 * NEW-012 / DI-TX-01: gọi khi KHÔNG mở được MongoDB transaction (standalone, thiếu
 * session...). Production: fail-closed → 503, không cho chạy nhiều bước không
 * transaction. Môi trường khác: cho phép chạy tiếp không transaction nhưng log cảnh báo.
 */
export function failClosedIfTransactionUnavailable(
  logger: { error(message: string): void; warn(message: string): void },
  operationName: string,
  error: unknown,
): void {
  const reason = error instanceof Error ? error.message : String(error);
  if (process.env.NODE_ENV === 'production') {
    logger.error(
      `CRITICAL: không mở được MongoDB transaction cho "${operationName}": ${reason}`,
    );
    throw new ServiceUnavailableException(
      `${operationName} yêu cầu MongoDB transaction để bảo đảm toàn vẹn dữ liệu. Vui lòng thử lại sau.`,
    );
  }
  logger.warn(
    `${operationName}: chạy KHÔNG transaction (môi trường ${process.env.NODE_ENV || 'development'}): ${reason}`,
  );
}
