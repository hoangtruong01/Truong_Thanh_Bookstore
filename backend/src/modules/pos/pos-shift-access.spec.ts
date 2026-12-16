import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { PosService } from './pos.service';
import { PosController } from './pos.controller';
import { UserRole } from '../../common/enums';

describe('POS shift detail ownership', () => {
  const owner = new Types.ObjectId().toString();
  const id = new Types.ObjectId().toString();
  const record = { _id: id, cashier: owner };
  let service: PosService;
  let findOne: jest.Mock;

  beforeEach(() => {
    findOne = jest.fn((filter: { cashier?: Types.ObjectId }) => {
      const query = {
        populate: jest.fn().mockReturnThis(),
        exec: async () =>
          !filter.cashier || filter.cashier.toString() === owner
            ? record
            : null,
      };
      return query;
    });
    // Exercise the actual service method with only its read model replaced.
    service = Object.create(PosService.prototype) as PosService;
    Object.assign(service, { shiftClosingModel: { findOne } });
  });

  it('allows own shift and forwards the authenticated principal from controller', async () => {
    const user = { _id: owner, role: UserRole.STAFF };
    const controller = new PosController(service);
    expect(await controller.getShiftClosingById(id, user)).toBe(record);
    expect(findOne).toHaveBeenCalledWith({
      _id: id,
      cashier: new Types.ObjectId(owner),
    });
  });

  it('returns not found for another employee shift', async () => {
    await expect(
      service.getShiftClosingById(id, {
        _id: new Types.ObjectId().toString(),
        role: UserRole.STAFF,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it.each([UserRole.ADMIN, UserRole.SUPER_ADMIN])(
    'allows %s to inspect shifts',
    async (role) => {
      expect(
        await service.getShiftClosingById(id, {
          _id: new Types.ObjectId().toString(),
          role,
        }),
      ).toBe(record);
      expect(findOne).toHaveBeenCalledWith({ _id: id });
    },
  );

  it('does not treat a missing role as an administrator', async () => {
    await expect(
      service.getShiftClosingById(id, { _id: new Types.ObjectId().toString() }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects invalid record and actor IDs before querying', async () => {
    await expect(
      service.getShiftClosingById('invalid', { _id: owner }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.getShiftClosingById(id, { _id: 'invalid' }),
    ).rejects.toThrow(ForbiddenException);
    expect(findOne).not.toHaveBeenCalled();
  });
});
