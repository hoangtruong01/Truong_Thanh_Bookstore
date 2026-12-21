import {
  addToSalesWindows,
  createSalesWindows,
  onlineLineNetQuantity,
  pendingPoBaseQuantity,
  posLineNetBaseQuantity,
} from './reorder-velocity';

describe('reorder-velocity (DI-05 / DI-06)', () => {
  describe('pendingPoBaseQuantity', () => {
    it('DI-06: đặt 10 thùng x24, đã nhận 48 cái (đơn vị cơ bản) => còn 192 cái', () => {
      expect(
        pendingPoBaseQuantity({
          orderedQuantity: 10,
          conversionRatio: 24,
          baseQuantity: 240,
          receivedQuantity: 48,
        }),
      ).toBe(192);
    });

    it('PO cũ không có baseQuantity: suy ra từ orderedQuantity x ratio', () => {
      expect(
        pendingPoBaseQuantity({
          orderedQuantity: 10,
          conversionRatio: 24,
          receivedQuantity: 48,
        }),
      ).toBe(192);
    });

    it('không âm khi nhận vượt', () => {
      expect(
        pendingPoBaseQuantity({ baseQuantity: 10, receivedQuantity: 12 }),
      ).toBe(0);
    });

    it('ratio thiếu/<=0 coi là 1', () => {
      expect(
        pendingPoBaseQuantity({ orderedQuantity: 5, conversionRatio: 0 }),
      ).toBe(5);
    });
  });

  describe('posLineNetBaseQuantity', () => {
    it('bán 2 hộp x10 trả 1 hộp => 10 cái', () => {
      expect(
        posLineNetBaseQuantity({
          quantity: 2,
          conversionRatio: 10,
          baseQuantity: 20,
          returnedQuantity: 1,
        }),
      ).toBe(10);
    });

    it('thiếu conversionRatio: suy ra từ baseQuantity/quantity', () => {
      expect(posLineNetBaseQuantity({ quantity: 3, baseQuantity: 30 })).toBe(
        30,
      );
    });

    it('dòng cũ không có baseQuantity: dùng quantity', () => {
      expect(posLineNetBaseQuantity({ quantity: 4, returnedQuantity: 1 })).toBe(
        3,
      );
    });

    it('trả vượt hoặc quantity 0 => 0', () => {
      expect(posLineNetBaseQuantity({ quantity: 1, returnedQuantity: 5 })).toBe(
        0,
      );
      expect(posLineNetBaseQuantity({ quantity: 0 })).toBe(0);
    });
  });

  describe('onlineLineNetQuantity', () => {
    it('trừ hàng trả, không âm', () => {
      expect(onlineLineNetQuantity({ quantity: 5, returnedQuantity: 2 })).toBe(
        3,
      );
      expect(onlineLineNetQuantity({ quantity: 1, returnedQuantity: 3 })).toBe(
        0,
      );
    });
  });

  describe('addToSalesWindows', () => {
    const now = new Date('2026-12-21T05:00:00Z');
    const day = 24 * 60 * 60 * 1000;
    const cutoffs = {
      d7: new Date(now.getTime() - 7 * day),
      d30: new Date(now.getTime() - 30 * day),
      d90: new Date(now.getTime() - 90 * day),
    };

    it('chia đúng cửa sổ 7/30/90 và bỏ qua ngoài 90 ngày', () => {
      const w = createSalesWindows();
      addToSalesWindows(w, 'p', 1, new Date(now.getTime() - 1 * day), cutoffs);
      addToSalesWindows(
        w,
        'p',
        10,
        new Date(now.getTime() - 20 * day),
        cutoffs,
      );
      addToSalesWindows(
        w,
        'p',
        100,
        new Date(now.getTime() - 80 * day),
        cutoffs,
      );
      addToSalesWindows(
        w,
        'p',
        1000,
        new Date(now.getTime() - 120 * day),
        cutoffs,
      );
      expect(w.sales7d.get('p')).toBe(1);
      expect(w.sales30d.get('p')).toBe(11);
      expect(w.sales90d.get('p')).toBe(111);
    });

    it('bỏ qua qty <= 0 và productId rỗng', () => {
      const w = createSalesWindows();
      addToSalesWindows(w, 'p', 0, now, cutoffs);
      addToSalesWindows(w, '', 5, now, cutoffs);
      expect(w.sales90d.size).toBe(0);
    });
  });
});
