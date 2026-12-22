import { Logger } from '@nestjs/common';
import { ClientSession } from 'mongoose';
import { OrderLoyaltyService } from './order-loyalty.service';
import { UsersService } from '../../users/users.service';
import { NotificationsService } from '../../notifications/notifications.service';

describe('OrderLoyaltyService.refundLoyaltyPoints (QA-FLAKY-01)', () => {
  const users = { refundLoyaltyPoints: jest.fn() };
  const service = new OrderLoyaltyService(
    users as unknown as UsersService,
    {} as NotificationsService,
  );
  const session = {} as ClientSession;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('write conflict inside a transaction: rethrows for retry, logs a warning (not an error)', async () => {
    const conflict = Object.assign(new Error('Write conflict'), {
      code: 112,
      codeName: 'WriteConflict',
    });
    users.refundLoyaltyPoints.mockRejectedValue(conflict);
    await expect(service.refundLoyaltyPoints('u1', 100, session)).rejects.toBe(
      conflict,
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('other failures inside a transaction: logged as error and rethrown', async () => {
    const boom = new Error('boom');
    users.refundLoyaltyPoints.mockRejectedValue(boom);
    await expect(service.refundLoyaltyPoints('u1', 100, session)).rejects.toBe(
      boom,
    );
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it('without a session: failure is logged and swallowed (unchanged behaviour)', async () => {
    users.refundLoyaltyPoints.mockRejectedValue(
      Object.assign(new Error('Write conflict'), { code: 112 }),
    );
    await expect(
      service.refundLoyaltyPoints('u1', 100),
    ).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it('zero points: no call', async () => {
    await service.refundLoyaltyPoints('u1', 0, session);
    expect(users.refundLoyaltyPoints).not.toHaveBeenCalled();
  });
});
