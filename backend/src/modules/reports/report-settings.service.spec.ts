import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Types } from 'mongoose';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../../common/enums';
import { ReportsController } from './reports.controller';
import { ReportSettingsService } from './report-settings.service';
import { RevenueMetricsService } from './revenue/revenue-metrics.service';

type Doc = {
  revenueIncludesShipping?: boolean;
  updatedAt?: Date;
  history?: Array<Record<string, unknown>>;
} | null;

function fakeSettingModel(initial: Doc) {
  let doc: Doc = initial;
  return {
    get doc() {
      return doc;
    },
    findOne: jest.fn(() => ({
      lean: () => ({ exec: () => Promise.resolve(doc) }),
    })),
    updateOne: jest.fn((_filter: unknown, update: Record<string, any>) => ({
      exec: () => {
        doc = {
          ...(doc || {}),
          ...update.$set,
          history: [...(doc?.history || []), ...update.$push.history.$each],
        };
        return Promise.resolve({ acknowledged: true });
      },
    })),
  };
}

const admin = { id: new Types.ObjectId().toString(), fullName: 'Quản trị A' };

describe('ReportSettingsService (DI-01)', () => {
  it('defaults to revenue including shipping when nothing is stored', async () => {
    const service = new ReportSettingsService(fakeSettingModel(null) as never);
    await expect(service.get()).resolves.toMatchObject({
      revenueIncludesShipping: true,
      history: [],
    });
  });

  it('defaults to including shipping when no model is available (legacy tests/tools)', async () => {
    await expect(new ReportSettingsService().get()).resolves.toMatchObject({
      revenueIncludesShipping: true,
    });
  });

  it('records who changed the definition and when, with from/to values', async () => {
    const model = fakeSettingModel(null);
    const service = new ReportSettingsService(model as never);

    const result = await service.update(
      { revenueIncludesShipping: false },
      admin,
    );

    expect(model.updateOne).toHaveBeenCalledTimes(1);
    const [filter, update, options] = model.updateOne.mock
      .calls[0] as unknown as [unknown, Record<string, any>, unknown];
    expect(filter).toEqual({ key: 'default' });
    expect(options).toEqual({ upsert: true });
    expect(update.$set).toEqual({ revenueIncludesShipping: false });
    expect(update.$push.history.$slice).toBe(-50);
    expect(result.revenueIncludesShipping).toBe(false);
    expect(result.history[0]).toMatchObject({
      field: 'revenueIncludesShipping',
      from: true,
      to: false,
      changedByName: 'Quản trị A',
    });
  });

  it('does not write or add history when the value is unchanged', async () => {
    const model = fakeSettingModel({
      revenueIncludesShipping: true,
      history: [],
    });
    const service = new ReportSettingsService(model as never);

    await service.update({ revenueIncludesShipping: true }, admin);
    await service.update({}, admin);

    expect(model.updateOne).not.toHaveBeenCalled();
  });

  it('returns the 10 most recent changes, newest first', async () => {
    const history = Array.from({ length: 12 }, (_, i) => ({
      field: 'revenueIncludesShipping',
      from: i % 2 === 0,
      to: i % 2 !== 0,
      changedAt: new Date(2026, 11, i + 1),
    }));
    const service = new ReportSettingsService(
      fakeSettingModel({ revenueIncludesShipping: false, history }) as never,
    );
    const view = await service.get();
    expect(view.history).toHaveLength(10);
    expect(view.history[0].changedAt).toEqual(new Date(2026, 11, 12));
  });
});

describe('RevenueMetricsService uses the stored shipping setting (DI-01)', () => {
  const day = new Date('2026-12-10T02:00:00.000Z'); // 09:00 VN
  const order = {
    subtotal: 200_000,
    discount: 0,
    shippingFee: 30_000,
    total: 230_000,
    orderStatus: 'DELIVERED',
    createdAt: day,
    revenueRecognizedAt: day,
    items: [],
  };
  const orderModel = {
    find: jest.fn((filter: Record<string, unknown>) => ({
      select: () => ({
        lean: () => ({
          exec: () =>
            Promise.resolve(
              'refundHistory.refundedAt' in filter ? [] : [order],
            ),
        }),
      }),
    })),
  };
  const start = new Date('2026-12-09T17:00:00.000Z');
  const end = new Date('2026-12-10T16:59:59.999Z');

  it.each([
    [true, 230_000],
    [false, 200_000],
  ])('revenueIncludesShipping=%s → total %d', async (include, expected) => {
    const settings = new ReportSettingsService(
      fakeSettingModel({ revenueIncludesShipping: include }) as never,
    );
    const metrics = new RevenueMetricsService(settings, orderModel as never);
    const { rows, includeShipping } = await metrics.getDailyRows(
      start,
      end,
      'WEB',
    );
    expect(includeShipping).toBe(include);
    expect(rows[0]).toMatchObject({ total: expected, shippingFee: 30_000 });
  });
});

describe('ReportsController settings routes — access (DI-01)', () => {
  // Metadata lives on the raw prototype method, so it must not be bound.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const handler = ReportsController.prototype.updateSettings;
  const ctxFor = (role: string): ExecutionContext =>
    ({
      getHandler: () => handler,
      getClass: () => ReportsController,
      switchToHttp: () => ({
        getRequest: () => ({ user: { role, status: true } }),
      }),
    }) as unknown as ExecutionContext;

  const guard = new RolesGuard(new Reflector());

  it('PATCH /reports/settings is guarded by RolesGuard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(RolesGuard);
  });

  it('ADMIN and SUPER_ADMIN may change the revenue definition', () => {
    expect(guard.canActivate(ctxFor(UserRole.ADMIN))).toBe(true);
    expect(guard.canActivate(ctxFor(UserRole.SUPER_ADMIN))).toBe(true);
  });

  it('STAFF (even with VIEW_REPORTS) cannot change it', () => {
    expect(() => guard.canActivate(ctxFor(UserRole.STAFF))).toThrow();
  });

  it('GET /reports/settings has no extra role guard (VIEW_REPORTS is enough)', () => {
    expect(
      Reflect.getMetadata(
        GUARDS_METADATA,
        // eslint-disable-next-line @typescript-eslint/unbound-method
        ReportsController.prototype.getSettings,
      ),
    ).toBeUndefined();
  });
});
