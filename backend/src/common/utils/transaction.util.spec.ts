import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import {
  isTransientWriteConflict,
  rethrowIfTransactionUnsupported,
  rethrowIfWriteConflict,
} from './transaction.util';

describe('transaction.util', () => {
  it('nhận diện WriteConflict (code 112, codeName, nhãn TransientTransactionError)', () => {
    expect(isTransientWriteConflict({ code: 112 })).toBe(true);
    expect(isTransientWriteConflict({ codeName: 'WriteConflict' })).toBe(true);
    expect(
      isTransientWriteConflict({ errorLabels: ['TransientTransactionError'] }),
    ).toBe(true);
    expect(
      isTransientWriteConflict({
        hasErrorLabel: (l: string) => l === 'TransientTransactionError',
      }),
    ).toBe(true);
    expect(isTransientWriteConflict({ code: 11000 })).toBe(false);
    expect(isTransientWriteConflict(new Error('x'))).toBe(false);
    expect(isTransientWriteConflict(null)).toBe(false);
  });

  it('rethrowIfWriteConflict → 409, lỗi khác giữ nguyên', () => {
    expect(() => rethrowIfWriteConflict({ code: 112 }, 'Đảo phiếu')).toThrow(
      ConflictException,
    );
    expect(() => rethrowIfWriteConflict(new Error('khác'))).not.toThrow();
  });

  it('rethrowIfTransactionUnsupported → 503 cho standalone', () => {
    expect(() =>
      rethrowIfTransactionUnsupported(
        new Error(
          'Transaction numbers are only allowed on a replica set member',
        ),
      ),
    ).toThrow(ServiceUnavailableException);
  });
});
