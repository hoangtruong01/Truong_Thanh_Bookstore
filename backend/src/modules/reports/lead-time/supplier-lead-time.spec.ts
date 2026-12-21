import {
  computeSupplierLeadTimes,
  endOfVnDay,
  LeadTimePo,
  percentile,
  poStartTime,
} from './supplier-lead-time';

const S1 = 'supplier-1';
const S2 = 'supplier-2';
const d = (s: string) => new Date(s);
const opts = {
  since: d('2026-01-01T00:00:00Z'),
  minSamples: 3,
  defaultLeadTimeDays: 3,
};

function po(
  id: string,
  supplier: string,
  status: string,
  sentAt?: string,
  extra: Partial<LeadTimePo> = {},
): LeadTimePo {
  return {
    _id: id,
    supplier,
    status,
    history: sentAt ? [{ status: 'SENT', timestamp: sentAt }] : [],
    ...extra,
  };
}

describe('supplier lead time (PROC-01)', () => {
  it('percentile nội suy tuyến tính', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([4], 0.9)).toBe(4);
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([0, 10], 0.9)).toBe(9);
  });

  it('mốc bắt đầu: ưu tiên SENT sớm nhất, thiếu thì approvedAt, thiếu cả hai → null', () => {
    expect(
      poStartTime(
        po('a', S1, 'SENT', undefined, {
          history: [
            { status: 'SENT', timestamp: '2026-03-05T00:00:00Z' },
            { status: 'SENT', timestamp: '2026-03-02T00:00:00Z' },
          ],
          approvedAt: '2026-03-01T00:00:00Z',
        }),
      ),
    ).toEqual({ at: d('2026-03-02T00:00:00Z').getTime(), source: 'SENT' });
    expect(
      poStartTime(
        po('b', S1, 'APPROVED', undefined, {
          approvedAt: '2026-03-01T00:00:00Z',
        }),
      ),
    ).toEqual({ at: d('2026-03-01T00:00:00Z').getTime(), source: 'APPROVED' });
    expect(poStartTime(po('c', S1, 'DRAFT'))).toBeNull();
  });

  it('đủ mẫu → HISTORY: trung vị tới nhận hoàn tất, nhận một phần chỉ vào firstReceipt', () => {
    const pos = [
      po('p1', S1, 'FULLY_RECEIVED', '2026-03-01T00:00:00Z'),
      po('p2', S1, 'FULLY_RECEIVED', '2026-04-01T00:00:00Z'),
      po('p3', S1, 'FULLY_RECEIVED', '2026-05-01T00:00:00Z'),
      po('p4', S1, 'PARTIALLY_RECEIVED', '2026-06-01T00:00:00Z'),
    ];
    const receipts = [
      // p1: nhận 2 đợt, ngày 2 và ngày 5 → full 4 ngày, first 1 ngày
      { purchaseOrder: 'p1', receivedAt: '2026-03-02T00:00:00Z' },
      { purchaseOrder: 'p1', receivedAt: '2026-03-05T00:00:00Z' },
      { purchaseOrder: 'p2', receivedAt: '2026-04-07T00:00:00Z' }, // 6
      { purchaseOrder: 'p3', receivedAt: '2026-05-03T12:00:00Z' }, // 2.5
      { purchaseOrder: 'p4', receivedAt: '2026-06-03T00:00:00Z' }, // first 2
      // phiếu đã xóa bị bỏ qua
      {
        purchaseOrder: 'p2',
        receivedAt: '2026-04-02T00:00:00Z',
        isDeleted: true,
      },
    ];
    const s = computeSupplierLeadTimes(pos, receipts, opts).get(S1)!;
    expect(s.sampleCount).toBe(3);
    expect(s.medianDays).toBe(4);
    expect(s.minDays).toBe(2.5);
    expect(s.maxDays).toBe(6);
    expect(s.firstReceiptSampleCount).toBe(4);
    expect(s.firstReceiptMedianDays).toBe(2.3); // [1, 2, 2.5, 6] → 2.25
    expect(s.source).toBe('HISTORY');
    expect(s.leadTimeDays).toBe(4);
  });

  it('thiếu mẫu → DEFAULT (giả định), vẫn trả số đo đã có', () => {
    const s = computeSupplierLeadTimes(
      [po('p1', S2, 'FULLY_RECEIVED', '2026-03-01T00:00:00Z')],
      [{ purchaseOrder: 'p1', receivedAt: '2026-03-11T00:00:00Z' }],
      opts,
    ).get(S2)!;
    expect(s.sampleCount).toBe(1);
    expect(s.medianDays).toBe(10);
    expect(s.source).toBe('DEFAULT');
    expect(s.leadTimeDays).toBe(3);
  });

  it('PO hủy, phiếu nhập trước mốc gửi, PO ngoài cửa sổ, PO nhận từ APPROVED', () => {
    const pos = [
      po('c1', S1, 'CANCELLED', '2026-03-01T00:00:00Z'),
      po('bad', S1, 'FULLY_RECEIVED', '2026-03-10T00:00:00Z'),
      po('old', S1, 'FULLY_RECEIVED', '2025-06-01T00:00:00Z'),
      po('ap', S1, 'FULLY_RECEIVED', undefined, {
        approvedAt: '2026-03-01T00:00:00Z',
      }),
    ];
    const receipts = [
      { purchaseOrder: 'bad', receivedAt: '2026-03-09T00:00:00Z' },
      { purchaseOrder: 'old', receivedAt: '2025-06-03T00:00:00Z' },
      { purchaseOrder: 'ap', receivedAt: '2026-03-03T00:00:00Z' },
    ];
    const s = computeSupplierLeadTimes(pos, receipts, opts).get(S1)!;
    expect(s.cancelledCount).toBe(1);
    expect(s.invalidCount).toBe(1);
    expect(s.sampleCount).toBe(1); // chỉ 'ap'
    expect(s.startedFromApprovedCount).toBe(1);
    expect(s.medianDays).toBe(2);
  });

  it('đúng hạn theo cuối ngày dự kiến giờ VN', () => {
    // Dự kiến 10/03 (VN). Nhận 10/03 23:00 VN = 16:00Z → đúng hạn; 11/03 01:00 VN → trễ.
    const pos = [
      po('a', S1, 'FULLY_RECEIVED', '2026-03-01T00:00:00Z', {
        expectedDeliveryDate: '2026-03-10T00:00:00+07:00',
      }),
      po('b', S1, 'FULLY_RECEIVED', '2026-03-01T00:00:00Z', {
        expectedDeliveryDate: '2026-03-10T00:00:00+07:00',
      }),
      po('c', S1, 'FULLY_RECEIVED', '2026-03-01T00:00:00Z'),
    ];
    const receipts = [
      { purchaseOrder: 'a', receivedAt: '2026-03-10T16:00:00Z' },
      { purchaseOrder: 'b', receivedAt: '2026-03-10T18:00:00Z' },
      { purchaseOrder: 'c', receivedAt: '2026-03-04T00:00:00Z' },
    ];
    const s = computeSupplierLeadTimes(pos, receipts, opts).get(S1)!;
    expect(s.onTimeEligible).toBe(2);
    expect(s.onTimeCount).toBe(1);
    expect(s.onTimeRate).toBe(50);
    expect(endOfVnDay(d('2026-03-10T00:00:00+07:00').getTime())).toBe(
      d('2026-03-10T16:59:59.999Z').getTime(),
    );
  });

  it('PO chưa có phiếu nhập không tạo thống kê', () => {
    const m = computeSupplierLeadTimes(
      [po('x', S1, 'SENT', '2026-03-01T00:00:00Z')],
      [],
      opts,
    );
    expect(m.size).toBe(0);
  });
});
