import { ServiceUnavailableException } from '@nestjs/common';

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
