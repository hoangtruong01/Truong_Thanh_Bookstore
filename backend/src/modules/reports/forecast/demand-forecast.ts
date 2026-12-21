/**
 * INV-FC-01 — baseline dự báo nhu cầu cho đề xuất nhập hàng (hàm thuần, không I/O).
 *
 * Chỉ là CÔNG CỤ THAM KHẢO: kết quả không thay `suggestedQty` hiện hành và không tự
 * tạo PO. Mọi tham số nghiệp vụ (mức phục vụ, chu kỳ đặt hàng, trọng số) đọc từ env,
 * chưa được chủ cửa hàng phê duyệt → luôn trả kèm `parameters` và `applied: false`.
 *
 * Không dùng LLM. Đơn vị số lượng: đơn vị cơ bản của sản phẩm (cùng tồn kho).
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export type LeadTimeBasis = 'MEDIAN' | 'P90';

export interface ForecastParameters {
  /** Hệ số z theo mức phục vụ mục tiêu (1.65 ≈ 95%). Chưa duyệt. */
  serviceLevelZ: number;
  /** Chu kỳ xem xét/đặt hàng (ngày). Chưa duyệt. */
  reviewPeriodDays: number;
  /** Trọng số cho tốc độ bán 7/30/90 ngày (tự chuẩn hoá tổng = 1). */
  weights: [number, number, number];
  /** Lead time dùng cho ROP: trung vị hay P90 (thận trọng hơn). */
  leadTimeBasis: LeadTimeBasis;
  /** Số điểm gốc tối đa cho backtest. */
  backtestOrigins: number;
}

export const DEFAULT_FORECAST_PARAMETERS: ForecastParameters = {
  serviceLevelZ: 1.65,
  reviewPeriodDays: 7,
  weights: [0.5, 0.3, 0.2],
  leadTimeBasis: 'MEDIAN',
  backtestOrigins: 8,
};

function num(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
) {
  const v = Number(raw);
  return raw !== undefined &&
    raw !== '' &&
    Number.isFinite(v) &&
    v >= min &&
    v <= max
    ? v
    : fallback;
}

/** Đọc tham số từ env; giá trị sai/thiếu → mặc định (không ném lỗi). */
export function forecastParametersFromEnv(
  env: Record<string, string | undefined> = process.env,
): ForecastParameters {
  const d = DEFAULT_FORECAST_PARAMETERS;
  let weights = d.weights;
  const rawW = env.INV_FC_WEIGHTS?.split(',').map((s) => Number(s.trim()));
  if (
    rawW &&
    rawW.length === 3 &&
    rawW.every((w) => Number.isFinite(w) && w >= 0) &&
    rawW.some((w) => w > 0)
  ) {
    weights = [rawW[0], rawW[1], rawW[2]];
  }
  return {
    serviceLevelZ: num(env.INV_FC_SERVICE_LEVEL_Z, d.serviceLevelZ, 0, 4),
    reviewPeriodDays: num(
      env.INV_FC_REVIEW_PERIOD_DAYS,
      d.reviewPeriodDays,
      1,
      90,
    ),
    weights,
    leadTimeBasis: env.INV_FC_LEAD_TIME_BASIS === 'P90' ? 'P90' : 'MEDIAN',
    backtestOrigins: Math.round(
      num(env.INV_FC_BACKTEST_ORIGINS, d.backtestOrigins, 1, 52),
    ),
  };
}

/**
 * Chuỗi bán theo ngày, phần tử cuối = 24h gần nhất. `series[i]` là lượng bán ròng
 * (đơn vị cơ bản) của ngày thứ i tính từ đầu cửa sổ.
 */
export type DailySeries = number[];

/** Cộng lượng bán vào chuỗi ngày theo thời điểm `at` (cửa sổ trượt kết thúc tại `now`). */
export function addToDailySeries(
  series: DailySeries,
  qty: number,
  at: Date,
  now: Date,
): void {
  if (!(qty > 0)) return;
  const ageDays = Math.floor((now.getTime() - at.getTime()) / DAY_MS);
  if (ageDays < 0 || ageDays >= series.length) return;
  series[series.length - 1 - ageDays] += qty;
}

function sum(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0);
}

/** Tốc độ bán trung bình/ngày trên `w` ngày cuối (cắt theo lịch sử sẵn có). */
function rateOver(history: number[], w: number): number {
  const n = Math.min(w, history.length);
  return n > 0 ? sum(history.slice(history.length - n)) / n : 0;
}

/** Trung bình động có trọng số của tốc độ 7/30/90 ngày. */
export function weightedDailyDemand(
  history: number[],
  weights: [number, number, number],
): number {
  const total = weights[0] + weights[1] + weights[2];
  if (!(total > 0) || history.length === 0) return 0;
  return (
    (weights[0] * rateOver(history, 7) +
      weights[1] * rateOver(history, 30) +
      weights[2] * rateOver(history, 90)) /
    total
  );
}

/** Độ lệch chuẩn mẫu của nhu cầu ngày (n − 1); < 2 điểm → 0. */
export function dailyStdDev(history: number[]): number {
  if (history.length < 2) return 0;
  const mean = sum(history) / history.length;
  const variance =
    history.reduce((s, x) => s + (x - mean) ** 2, 0) / (history.length - 1);
  return Math.sqrt(variance);
}

export interface BacktestResult {
  /** Số điểm gốc đã đánh giá. */
  samples: number;
  horizonDays: number;
  /** Σ|thực − dự báo| / Σ thực. null khi Σ thực = 0. */
  wape: number | null;
  /** (Σ dự báo − Σ thực) / Σ thực; dương = dự báo cao. null khi Σ thực = 0. */
  bias: number | null;
  /** Tỷ lệ kỳ có nhu cầu thực ≤ dự báo + tồn an toàn (mức phục vụ đạt được). */
  coverageRate: number | null;
}

/**
 * Backtest gốc trượt: tại mỗi gốc t chỉ dùng dữ liệu trước t để dự báo tổng nhu cầu
 * `horizonDays` ngày tiếp theo, so với thực tế. Gốc cách nhau 7 ngày, lùi từ cuối chuỗi.
 * Cần tối thiểu 14 ngày lịch sử trước gốc.
 */
export function backtestForecast(
  series: DailySeries,
  horizonDays: number,
  params: ForecastParameters,
): BacktestResult {
  const h = Math.max(1, Math.round(horizonDays));
  const minHistory = 14;
  let samples = 0;
  let actualSum = 0;
  let absErr = 0;
  let forecastSum = 0;
  let covered = 0;
  for (
    let origin = series.length - h;
    origin >= minHistory && samples < params.backtestOrigins;
    origin -= 7
  ) {
    const history = series.slice(0, origin);
    const d = weightedDailyDemand(history, params.weights);
    const sigma = dailyStdDev(history.slice(-90));
    const forecast = d * h;
    const safety = params.serviceLevelZ * sigma * Math.sqrt(h);
    const actual = sum(series.slice(origin, origin + h));
    samples += 1;
    actualSum += actual;
    forecastSum += forecast;
    absErr += Math.abs(actual - forecast);
    if (actual <= forecast + safety) covered += 1;
  }
  const r4 = (x: number) => Math.round(x * 10000) / 10000;
  return {
    samples,
    horizonDays: h,
    wape: actualSum > 0 ? r4(absErr / actualSum) : null,
    bias: actualSum > 0 ? r4((forecastSum - actualSum) / actualSum) : null,
    coverageRate: samples > 0 ? r4(covered / samples) : null,
  };
}

export interface DemandForecastInput {
  series: DailySeries;
  currentStock: number;
  pendingPoQty: number;
  leadTimeDays: number;
  /** P90 lead time nếu có lịch sử; null → dùng leadTimeDays. */
  leadTimeP90Days: number | null;
}

export interface DemandForecast {
  method: 'WMA_7_30_90';
  avgDailyDemand: number;
  demandStdDev: number;
  leadTimeUsedDays: number;
  safetyStock: number;
  reorderPoint: number;
  orderUpToLevel: number;
  /** Lượng nhập theo mô hình (tham khảo) — KHÔNG thay `suggestedQty`. */
  modelSuggestedQty: number;
  belowReorderPoint: boolean;
  /** Ngày có bán / tổng ngày trong chuỗi — thấp = nhu cầu rời rạc, mô hình kém tin cậy. */
  nonZeroDayRatio: number;
  backtest: BacktestResult;
  applied: false;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function forecastDemand(
  input: DemandForecastInput,
  params: ForecastParameters,
): DemandForecast {
  const { series } = input;
  const d = weightedDailyDemand(series, params.weights);
  const sigma = dailyStdDev(series);
  const leadTime = Math.max(
    0,
    params.leadTimeBasis === 'P90' && input.leadTimeP90Days !== null
      ? input.leadTimeP90Days
      : input.leadTimeDays,
  );
  const safetyStock = Math.ceil(
    params.serviceLevelZ * sigma * Math.sqrt(leadTime),
  );
  const reorderPoint = Math.ceil(d * leadTime) + safetyStock;
  const orderUpToLevel =
    Math.ceil(d * (leadTime + params.reviewPeriodDays)) + safetyStock;
  const position = (input.currentStock || 0) + (input.pendingPoQty || 0);
  const nonZero = series.filter((x) => x > 0).length;
  return {
    method: 'WMA_7_30_90',
    avgDailyDemand: r2(d),
    demandStdDev: r2(sigma),
    leadTimeUsedDays: leadTime,
    safetyStock,
    reorderPoint,
    orderUpToLevel,
    modelSuggestedQty:
      position <= reorderPoint ? Math.max(0, orderUpToLevel - position) : 0,
    belowReorderPoint: position <= reorderPoint,
    nonZeroDayRatio: series.length > 0 ? r2(nonZero / series.length) : 0,
    backtest: backtestForecast(
      series,
      leadTime + params.reviewPeriodDays,
      params,
    ),
    applied: false,
  };
}

export const DEMAND_FORECAST_DEFINITION =
  'Dự báo baseline (INV-FC-01): nhu cầu/ngày = trung bình có trọng số của tốc độ bán 7/30/90 ngày (POS + online đã ghi nhận, đơn vị cơ bản). ' +
  'Tồn an toàn = z × độ lệch chuẩn nhu cầu ngày × √lead time. Điểm đặt hàng (ROP) = nhu cầu × lead time + tồn an toàn. ' +
  'Mức tồn mục tiêu = nhu cầu × (lead time + chu kỳ xem xét) + tồn an toàn. Lượng nhập mô hình chỉ khác 0 khi tồn + hàng đang về ≤ ROP. ' +
  'Backtest gốc trượt mỗi 7 ngày trên 90 ngày gần nhất: WAPE, độ lệch, tỷ lệ phủ.';

export const DEMAND_FORECAST_LIMITATIONS = [
  'Chỉ để tham khảo: không thay số lượng đề xuất hiện hành và không tự tạo đơn nhập (applied = false).',
  'Mức phục vụ (z), chu kỳ xem xét, trọng số và cơ sở lead time là tham số mặc định chưa được chủ cửa hàng phê duyệt (cấu hình qua env INV_FC_*).',
  'Chưa áp hệ số mùa vụ (cần ≥ 1 năm lịch sử); mùa khai giảng/Tết có thể làm dự báo thấp hơn thực tế.',
  'Nhu cầu rời rạc (ít ngày có bán) làm độ lệch chuẩn và backtest kém tin cậy — xem nonZeroDayRatio.',
  'Không tính biến động lead time vào tồn an toàn; dùng P90 (INV_FC_LEAD_TIME_BASIS=P90) nếu cần thận trọng hơn.',
  'Hàng hết tồn trong quá khứ làm nhu cầu bị đánh giá thấp (bán bị chặn, không quan sát được nhu cầu thật).',
];
