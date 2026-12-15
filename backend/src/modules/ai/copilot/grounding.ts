/**
 * Kiểm tra "grounding" số liệu: mọi con số lớn trong câu trả lời của AI phải
 * truy được về một giá trị trong kết quả công cụ backend. Không chặn câu trả lời,
 * nhưng trả về danh sách số chưa đối chiếu được để UI cảnh báo người dùng.
 *
 * Giới hạn đã biết: chỉ kiểm tra số >= 1.000 (tiền, số lượng lớn); không xác minh
 * phần trăm nhỏ, ngày tháng, hay số do AI tự tính chênh lệch giữa hai kỳ.
 */

const NUMBER_WITH_UNIT =
  /(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)\s*(tỷ|tỉ|triệu|tr|nghìn|ngàn|k)?/giu;

const UNIT_SCALE: Record<string, number> = {
  tỷ: 1e9,
  tỉ: 1e9,
  triệu: 1e6,
  tr: 1e6,
  nghìn: 1e3,
  ngàn: 1e3,
  k: 1e3,
};

const MIN_CHECKED_VALUE = 1000;

/** Chuyển chuỗi số kiểu Việt Nam ("1.234.567", "12,5") sang number. */
export function parseVnNumber(raw: string): number {
  const groupedDots = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw);
  const groupedCommas = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw);
  if (groupedDots) return Number(raw.replace(/\./g, '').replace(',', '.'));
  if (groupedCommas) return Number(raw.replace(/,/g, ''));
  return Number(raw.replace(',', '.'));
}

export interface ExtractedNumber {
  text: string;
  value: number;
  scaled: boolean;
}

export function extractNumbers(text: string): ExtractedNumber[] {
  const results: ExtractedNumber[] = [];
  for (const match of text.matchAll(NUMBER_WITH_UNIT)) {
    const base = parseVnNumber(match[1]);
    if (!Number.isFinite(base)) continue;
    const unit = match[2]?.toLowerCase();
    const scale = unit ? (UNIT_SCALE[unit] ?? 1) : 1;
    const value = base * scale;
    // Bỏ qua năm (2020–2100) đứng riêng, thường là ngày tháng.
    if (!unit && Number.isInteger(value) && value >= 1900 && value <= 2100) {
      continue;
    }
    if (Math.abs(value) < MIN_CHECKED_VALUE) continue;
    results.push({ text: match[0].trim(), value, scaled: scale !== 1 });
  }
  return results;
}

export function collectNumbers(value: unknown, out = new Set<number>()) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.add(value);
  } else if (Array.isArray(value)) {
    for (const v of value) collectNumbers(v, out);
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectNumbers(v, out);
    }
  }
  return out;
}

export interface GroundingReport {
  checked: number;
  unverified: string[];
}

export function checkGrounding(
  answer: string,
  toolData: unknown[],
): GroundingReport {
  const known = [...collectNumbers(toolData)];
  const numbers = extractNumbers(answer);
  const unverified: string[] = [];

  for (const n of numbers) {
    // Số viết tắt "12,5 triệu" được làm tròn khi diễn đạt → cho phép sai số 1%.
    const tolerance = (k: number) =>
      n.scaled ? Math.max(1, Math.abs(k) * 0.01) : 1;
    const grounded = known.some((k) => Math.abs(k - n.value) <= tolerance(k));
    if (!grounded) unverified.push(n.text);
  }
  return { checked: numbers.length, unverified: [...new Set(unverified)] };
}
