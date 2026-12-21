/**
 * PROC-01: Lead time nhà cung cấp đo từ dữ liệu PO ↔ phiếu nhập (GR) thực tế.
 *
 * Định nghĩa:
 *  - Bắt đầu: thời điểm PO được GỬI cho NCC (history SENT). PO nhận hàng thẳng từ
 *    trạng thái APPROVED (không có bước gửi) dùng `approvedAt` → `startSource = APPROVED`.
 *    Không có cả hai → PO không đủ dữ liệu.
 *  - Nhận đầu tiên: `receivedAt` sớm nhất của phiếu nhập hợp lệ (không xóa).
 *  - Nhận hoàn tất: chỉ PO FULLY_RECEIVED; `receivedAt` muộn nhất trong các phiếu nhập.
 *  - Lead time chính (`leadTimeDays`) = trung vị số ngày tới NHẬN HOÀN TẤT, vì đề
 *    xuất nhập cần biết khi nào có đủ hàng. Nhận đầu tiên báo cáo riêng.
 *  - Đúng hạn: PO hoàn tất có `expectedDeliveryDate`; đúng hạn nếu nhận hoàn tất không
 *    muộn hơn cuối ngày dự kiến theo giờ Việt Nam.
 *  - Loại khỏi mẫu: PO hủy (đếm `cancelledCount`), phiếu nhập trước thời điểm bắt đầu
 *    (`invalidCount`), PO bắt đầu ngoài cửa sổ quan sát.
 *  - Đủ dữ liệu khi số mẫu hoàn tất ≥ `minSamples`; nếu không, `leadTimeDays` lấy
 *    `defaultLeadTimeDays` và `source = DEFAULT` — là GIẢ ĐỊNH, không phải số đo.
 */

import type { Types } from 'mongoose';

type Id = string | Types.ObjectId;

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface LeadTimePo {
  _id: Id;
  supplier: Id;
  status: string;
  approvedAt?: Date | string | null;
  expectedDeliveryDate?: Date | string | null;
  history?: Array<{ status?: string; timestamp?: Date | string | null }>;
}

export interface LeadTimeReceipt {
  purchaseOrder: Id;
  receivedAt?: Date | string | null;
  isDeleted?: boolean;
}

export interface LeadTimeOptions {
  /** Chỉ lấy PO có thời điểm bắt đầu ≥ mốc này. */
  since: Date;
  minSamples: number;
  defaultLeadTimeDays: number;
}

export type LeadTimeSource = 'HISTORY' | 'DEFAULT';

export interface SupplierLeadTimeStats {
  supplierId: string;
  /** Số PO đã nhận hoàn tất dùng làm mẫu. */
  sampleCount: number;
  /** Số PO có ít nhất một lần nhận (kể cả đang nhận dở). */
  firstReceiptSampleCount: number;
  medianDays: number | null;
  p90Days: number | null;
  meanDays: number | null;
  minDays: number | null;
  maxDays: number | null;
  firstReceiptMedianDays: number | null;
  /** Số PO hoàn tất có ngày dự kiến giao. */
  onTimeEligible: number;
  onTimeCount: number;
  /** % đúng hạn; null khi không có PO nào có ngày dự kiến. */
  onTimeRate: number | null;
  startedFromApprovedCount: number;
  cancelledCount: number;
  invalidCount: number;
  /** Lead time dùng cho đề xuất nhập (ngày, làm tròn lên). */
  leadTimeDays: number;
  source: LeadTimeSource;
  lastReceivedAt: string | null;
}

const toTime = (d: unknown): number | null => {
  if (!d) return null;
  const t = new Date(d as string).getTime();
  return Number.isFinite(t) ? t : null;
};

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Phân vị theo nội suy tuyến tính trên mảng đã sắp xếp tăng dần. */
export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/** Cuối ngày (23:59:59.999) giờ Việt Nam của một thời điểm. */
export function endOfVnDay(t: number): number {
  const vn = t + VN_OFFSET_MS;
  const dayStart = vn - (((vn % DAY_MS) + DAY_MS) % DAY_MS);
  return dayStart + DAY_MS - 1 - VN_OFFSET_MS;
}

export function poStartTime(
  po: LeadTimePo,
): { at: number; source: 'SENT' | 'APPROVED' } | null {
  const sent = (po.history || [])
    .filter((h) => h.status === 'SENT')
    .map((h) => toTime(h.timestamp))
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b)[0];
  if (sent !== undefined) return { at: sent, source: 'SENT' };
  const approved = toTime(po.approvedAt);
  if (approved !== null) return { at: approved, source: 'APPROVED' };
  return null;
}

export function computeSupplierLeadTimes(
  pos: LeadTimePo[],
  receipts: LeadTimeReceipt[],
  options: LeadTimeOptions,
): Map<string, SupplierLeadTimeStats> {
  const receiptsByPo = new Map<string, number[]>();
  for (const r of receipts) {
    if (r.isDeleted) continue;
    const t = toTime(r.receivedAt);
    if (t === null) continue;
    const key = String(r.purchaseOrder);
    const list = receiptsByPo.get(key) || [];
    list.push(t);
    receiptsByPo.set(key, list);
  }

  interface Acc {
    full: number[];
    first: number[];
    onTimeEligible: number;
    onTime: number;
    fromApproved: number;
    cancelled: number;
    invalid: number;
    lastReceived: number | null;
  }
  const bySupplier = new Map<string, Acc>();
  const acc = (id: string): Acc => {
    let a = bySupplier.get(id);
    if (!a) {
      a = {
        full: [],
        first: [],
        onTimeEligible: 0,
        onTime: 0,
        fromApproved: 0,
        cancelled: 0,
        invalid: 0,
        lastReceived: null,
      };
      bySupplier.set(id, a);
    }
    return a;
  };
  const since = options.since.getTime();

  for (const po of pos) {
    const supplierId = po.supplier ? String(po.supplier) : '';
    if (!supplierId) continue;
    const start = poStartTime(po);
    if (po.status === 'CANCELLED') {
      if (!start || start.at >= since) acc(supplierId).cancelled += 1;
      continue;
    }
    if (!start) {
      if (receiptsByPo.has(String(po._id))) acc(supplierId).invalid += 1;
      continue;
    }
    if (start.at < since) continue;
    const times = (receiptsByPo.get(String(po._id)) || []).sort(
      (a, b) => a - b,
    );
    if (times.length === 0) continue;

    const a = acc(supplierId);
    if (times[0] < start.at) {
      a.invalid += 1;
      continue;
    }
    if (start.source === 'APPROVED') a.fromApproved += 1;
    a.first.push((times[0] - start.at) / DAY_MS);
    const last = times[times.length - 1];
    a.lastReceived = Math.max(a.lastReceived ?? 0, last);

    if (po.status === 'FULLY_RECEIVED') {
      a.full.push((last - start.at) / DAY_MS);
      const expected = toTime(po.expectedDeliveryDate);
      if (expected !== null) {
        a.onTimeEligible += 1;
        if (last <= endOfVnDay(expected)) a.onTime += 1;
      }
    }
  }

  const out = new Map<string, SupplierLeadTimeStats>();
  for (const [supplierId, a] of bySupplier) {
    const full = [...a.full].sort((x, y) => x - y);
    const first = [...a.first].sort((x, y) => x - y);
    const median = percentile(full, 0.5);
    const enough = full.length >= options.minSamples && median !== null;
    out.set(supplierId, {
      supplierId,
      sampleCount: full.length,
      firstReceiptSampleCount: first.length,
      medianDays: median === null ? null : round1(median),
      p90Days: full.length ? round1(percentile(full, 0.9)!) : null,
      meanDays: full.length
        ? round1(full.reduce((s, x) => s + x, 0) / full.length)
        : null,
      minDays: full.length ? round1(full[0]) : null,
      maxDays: full.length ? round1(full[full.length - 1]) : null,
      firstReceiptMedianDays: first.length
        ? round1(percentile(first, 0.5)!)
        : null,
      onTimeEligible: a.onTimeEligible,
      onTimeCount: a.onTime,
      onTimeRate: a.onTimeEligible
        ? Math.round((a.onTime / a.onTimeEligible) * 1000) / 10
        : null,
      startedFromApprovedCount: a.fromApproved,
      cancelledCount: a.cancelled,
      invalidCount: a.invalid,
      leadTimeDays: enough
        ? Math.max(1, Math.ceil(median - 1e-9))
        : options.defaultLeadTimeDays,
      source: enough ? 'HISTORY' : 'DEFAULT',
      lastReceivedAt:
        a.lastReceived !== null ? new Date(a.lastReceived).toISOString() : null,
    });
  }
  return out;
}

export const LEAD_TIME_DEFINITION =
  'Lead time NCC = số ngày từ lúc gửi PO cho NCC (bước SENT; thiếu thì lúc duyệt) đến phiếu nhập hoàn tất của PO, trung vị trên các PO đã nhận đủ trong cửa sổ quan sát. Đúng hạn: nhận hoàn tất không muộn hơn cuối ngày dự kiến (giờ VN).';

export const LEAD_TIME_LIMITATIONS = [
  'NCC có ít mẫu hơn ngưỡng tối thiểu dùng lead time MẶC ĐỊNH (source = DEFAULT), là giả định chứ không phải số đo.',
  'Thời điểm nhận là lúc lập phiếu nhập trên hệ thống; nhập phiếu trễ so với ngày hàng về thực tế sẽ làm lead time dài hơn.',
  'PO nhận thẳng từ trạng thái Đã duyệt (không có bước Gửi) tính từ lúc duyệt.',
];
