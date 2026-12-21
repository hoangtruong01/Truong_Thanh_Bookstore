import {
  DAY_MS,
  DEFAULT_FORECAST_PARAMETERS,
  DEMAND_FORECAST_LIMITATIONS,
  ForecastParameters,
  addToDailySeries,
  backtestForecast,
  dailyStdDev,
  forecastDemand,
  forecastParametersFromEnv,
  weightedDailyDemand,
} from './demand-forecast';

const P: ForecastParameters = { ...DEFAULT_FORECAST_PARAMETERS };
const flat = (n: number, v: number) => Array.from({ length: n }, () => v);

describe('INV-FC-01 demand forecast', () => {
  describe('forecastParametersFromEnv', () => {
    it('dùng mặc định khi env trống', () => {
      expect(forecastParametersFromEnv({})).toEqual(
        DEFAULT_FORECAST_PARAMETERS,
      );
    });

    it('đọc giá trị hợp lệ', () => {
      expect(
        forecastParametersFromEnv({
          INV_FC_SERVICE_LEVEL_Z: '2.33',
          INV_FC_REVIEW_PERIOD_DAYS: '14',
          INV_FC_WEIGHTS: '1, 0, 0',
          INV_FC_LEAD_TIME_BASIS: 'P90',
          INV_FC_BACKTEST_ORIGINS: '4',
        }),
      ).toEqual({
        serviceLevelZ: 2.33,
        reviewPeriodDays: 14,
        weights: [1, 0, 0],
        leadTimeBasis: 'P90',
        backtestOrigins: 4,
      });
    });

    it('bỏ qua giá trị sai và quay về mặc định', () => {
      const p = forecastParametersFromEnv({
        INV_FC_SERVICE_LEVEL_Z: 'abc',
        INV_FC_REVIEW_PERIOD_DAYS: '0',
        INV_FC_WEIGHTS: '0,0,0',
        INV_FC_LEAD_TIME_BASIS: 'MAX',
      });
      expect(p).toEqual(DEFAULT_FORECAST_PARAMETERS);
      expect(
        forecastParametersFromEnv({ INV_FC_WEIGHTS: '1,-1,1' }).weights,
      ).toEqual(DEFAULT_FORECAST_PARAMETERS.weights);
    });
  });

  describe('addToDailySeries', () => {
    const now = new Date('2026-12-21T10:00:00Z');
    it('đặt lượng bán vào đúng ô theo tuổi (ngày), bỏ ngoài cửa sổ và tương lai', () => {
      const s = flat(5, 0);
      addToDailySeries(s, 3, new Date(now.getTime() - 1000), now); // hôm nay
      addToDailySeries(s, 2, new Date(now.getTime() - 2 * DAY_MS - 1), now);
      addToDailySeries(s, 9, new Date(now.getTime() - 5 * DAY_MS), now); // ngoài
      addToDailySeries(s, 9, new Date(now.getTime() + DAY_MS), now); // tương lai
      addToDailySeries(s, 0, now, now);
      expect(s).toEqual([0, 0, 2, 0, 3]);
    });
  });

  describe('weightedDailyDemand / dailyStdDev', () => {
    it('chuỗi đều → nhu cầu = giá trị ngày, độ lệch 0', () => {
      const s = flat(90, 4);
      expect(weightedDailyDemand(s, P.weights)).toBeCloseTo(4);
      expect(dailyStdDev(s)).toBe(0);
    });

    it('trọng số nghiêng về 7 ngày gần nhất', () => {
      const s = [...flat(83, 0), ...flat(7, 10)];
      // rate7 = 10, rate30 = 70/30, rate90 = 70/90
      const expected = 0.5 * 10 + 0.3 * (70 / 30) + 0.2 * (70 / 90);
      expect(weightedDailyDemand(s, P.weights)).toBeCloseTo(expected);
      expect(weightedDailyDemand(s, [0, 0, 1])).toBeCloseTo(70 / 90);
    });

    it('lịch sử ngắn hơn cửa sổ → chia theo số ngày có thật', () => {
      expect(weightedDailyDemand([6, 6], [0, 0, 1])).toBeCloseTo(6);
      expect(weightedDailyDemand([], P.weights)).toBe(0);
    });

    it('độ lệch chuẩn mẫu (n−1)', () => {
      expect(dailyStdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
      expect(dailyStdDev([5])).toBe(0);
    });
  });

  describe('forecastDemand', () => {
    it('tính SS, ROP, mức tồn mục tiêu và lượng nhập mô hình', () => {
      // nhu cầu 10/ngày xen kẽ 6/14 → mean 10, sd ≈ 4.02
      const s = Array.from({ length: 90 }, (_, i) => (i % 2 ? 14 : 6));
      const f = forecastDemand(
        {
          series: s,
          currentStock: 20,
          pendingPoQty: 10,
          leadTimeDays: 4,
          leadTimeP90Days: 9,
        },
        P,
      );
      const sigma = dailyStdDev(s);
      const ss = Math.ceil(1.65 * sigma * Math.sqrt(4));
      const d = weightedDailyDemand(s, P.weights);
      expect(f.leadTimeUsedDays).toBe(4);
      expect(f.safetyStock).toBe(ss);
      expect(f.reorderPoint).toBe(Math.ceil(d * 4) + ss);
      expect(f.orderUpToLevel).toBe(Math.ceil(d * 11) + ss);
      expect(f.belowReorderPoint).toBe(true);
      expect(f.modelSuggestedQty).toBe(f.orderUpToLevel - 30);
      expect(f.applied).toBe(false);
      expect(f.nonZeroDayRatio).toBe(1);
    });

    it('không đề xuất khi tồn + hàng đang về còn trên ROP', () => {
      const f = forecastDemand(
        {
          series: flat(90, 2),
          currentStock: 100,
          pendingPoQty: 0,
          leadTimeDays: 3,
          leadTimeP90Days: null,
        },
        P,
      );
      expect(f.reorderPoint).toBe(6);
      expect(f.belowReorderPoint).toBe(false);
      expect(f.modelSuggestedQty).toBe(0);
    });

    it('P90 chỉ dùng khi bật và có lịch sử', () => {
      const input = {
        series: flat(90, 1),
        currentStock: 0,
        pendingPoQty: 0,
        leadTimeDays: 3,
        leadTimeP90Days: 8 as number | null,
      };
      const p90 = { ...P, leadTimeBasis: 'P90' as const };
      expect(forecastDemand(input, p90).leadTimeUsedDays).toBe(8);
      expect(
        forecastDemand({ ...input, leadTimeP90Days: null }, p90)
          .leadTimeUsedDays,
      ).toBe(3);
      expect(forecastDemand(input, P).leadTimeUsedDays).toBe(3);
    });

    it('không bán gì → mọi chỉ số bằng 0, backtest không có WAPE', () => {
      const f = forecastDemand(
        {
          series: flat(90, 0),
          currentStock: 0,
          pendingPoQty: 0,
          leadTimeDays: 3,
          leadTimeP90Days: null,
        },
        P,
      );
      expect(f.avgDailyDemand).toBe(0);
      expect(f.safetyStock).toBe(0);
      expect(f.reorderPoint).toBe(0);
      expect(f.modelSuggestedQty).toBe(0);
      expect(f.backtest.wape).toBeNull();
      expect(f.nonZeroDayRatio).toBe(0);
    });
  });

  describe('backtestForecast', () => {
    it('chuỗi đều → WAPE 0, bias 0, phủ 100%', () => {
      const r = backtestForecast(flat(90, 5), 10, P);
      expect(r.samples).toBe(P.backtestOrigins);
      expect(r.horizonDays).toBe(10);
      expect(r.wape).toBe(0);
      expect(r.bias).toBe(0);
      expect(r.coverageRate).toBe(1);
    });

    it('nhu cầu tăng đột biến cuối kỳ → dự báo thấp (bias âm)', () => {
      const s = [...flat(70, 2), ...flat(20, 20)];
      const r = backtestForecast(s, 7, P);
      expect(r.bias).not.toBeNull();
      expect(r.bias!).toBeLessThan(0);
      expect(r.coverageRate!).toBeLessThan(1);
    });

    it('không dùng dữ liệu tương lai: dự báo tại gốc chỉ phụ thuộc lịch sử trước gốc', () => {
      const base = flat(90, 3);
      const spiked = [...base];
      spiked[89] = 1000; // chỉ ảnh hưởng thực tế của gốc cuối, không ảnh hưởng dự báo
      const a = backtestForecast(base, 7, { ...P, backtestOrigins: 1 });
      const b = backtestForecast(spiked, 7, { ...P, backtestOrigins: 1 });
      expect(a.bias).toBe(0);
      // forecast = 21, actual = 18 + 1000
      expect(b.bias).toBeCloseTo((21 - 1018) / 1018, 4);
    });

    it('lịch sử quá ngắn → 0 mẫu', () => {
      const r = backtestForecast(flat(15, 1), 7, P);
      expect(r.samples).toBe(0);
      expect(r.wape).toBeNull();
      expect(r.coverageRate).toBeNull();
    });
  });

  it('giới hạn công bố rõ tính chất tham khảo và tham số chưa duyệt', () => {
    expect(DEMAND_FORECAST_LIMITATIONS.join(' ')).toMatch(/applied = false/);
    expect(DEMAND_FORECAST_LIMITATIONS.join(' ')).toMatch(
      /chưa được chủ cửa hàng phê duyệt/,
    );
    expect(DEMAND_FORECAST_LIMITATIONS.join(' ')).toMatch(/mùa vụ/);
  });
});
