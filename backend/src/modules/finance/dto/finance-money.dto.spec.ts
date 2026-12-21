import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  CreateCashAccountDto,
  CreateCustomerReceivableDto,
} from './finance.dto';
import {
  CreateCustomerCreditProfileDto,
  UpdateCustomerCreditProfileDto,
} from './customer-credit.dto';

/**
 * DI-12-VAL — số tiền VND do người dùng nhập ở module tài chính phải là số nguyên,
 * đồng bộ với `amount` của phiếu thu/chi và thanh toán (đã dùng @IsInt).
 */
function errorsOf<T extends object>(cls: new () => T, plain: object): string[] {
  return validateSync(plainToInstance(cls, plain)).map((e) => e.property);
}

describe('DI-12-VAL finance money DTOs', () => {
  const receivable = {
    customerName: 'Khách A',
    invoiceCode: 'HD-001',
    dueDate: '2026-12-31',
  };
  const creditProfile = { customerName: 'Khách A' };

  it.each([
    [
      'CreateCashAccountDto.openingBalance',
      CreateCashAccountDto,
      { name: 'Quỹ', type: 'CASH' },
      'openingBalance',
    ],
    [
      'CreateCustomerReceivableDto.totalAmount',
      CreateCustomerReceivableDto,
      receivable,
      'totalAmount',
    ],
    [
      'CreateCustomerReceivableDto.creditLimit',
      CreateCustomerReceivableDto,
      { ...receivable, totalAmount: 1000 },
      'creditLimit',
    ],
    [
      'CreateCustomerCreditProfileDto.creditLimit',
      CreateCustomerCreditProfileDto,
      creditProfile,
      'creditLimit',
    ],
    [
      'UpdateCustomerCreditProfileDto.creditLimit',
      UpdateCustomerCreditProfileDto,
      {},
      'creditLimit',
    ],
  ] as Array<[string, new () => object, object, string]>)(
    '%s từ chối số lẻ, chấp nhận số nguyên (kể cả chuỗi số)',
    (_n, cls, base, field) => {
      const withAmount = (v: unknown) => ({
        totalAmount: 1000,
        creditLimit: 0,
        ...base,
        [field]: v,
      });
      expect(errorsOf(cls, withAmount(1500.5))).toContain(field);
      expect(errorsOf(cls, withAmount(-1))).toContain(field);
      expect(errorsOf(cls, withAmount(1500))).not.toContain(field);
      expect(errorsOf(cls, withAmount('2000000'))).not.toContain(field);
    },
  );
});
