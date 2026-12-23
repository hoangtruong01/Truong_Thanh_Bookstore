import { AuditChange } from './audit-log.types';

/** Tên trường không bao giờ được lưu giá trị vào nhật ký. */
const SECRET_KEY = /pass(word)?|token|otp|secret|hash|apikey|api_key|cookie/i;
const MAX_STRING = 200;
const MAX_ARRAY = 50;
const MAX_DEPTH = 3;

export function isSecretKey(key: string): boolean {
  return SECRET_KEY.test(key);
}

/**
 * Chuẩn hoá một giá trị trước khi lưu nhật ký: cắt chuỗi dài, giới hạn mảng/độ
 * sâu, ObjectId/Date → chuỗi, loại bỏ khóa bí mật. Không bao giờ throw.
 */
export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'object') {
    const maybeId = value as { _bsontype?: string; toHexString?: () => string };
    if (
      maybeId._bsontype === 'ObjectId' &&
      typeof maybeId.toHexString === 'function'
    ) {
      return maybeId.toHexString();
    }
    if (depth >= MAX_DEPTH) return '[…]';
    if (Array.isArray(value)) {
      return value
        .slice(0, MAX_ARRAY)
        .map((v) => sanitizeAuditValue(v, depth + 1));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSecretKey(k) || typeof v === 'function') continue;
      out[k] = sanitizeAuditValue(v, depth + 1);
    }
    return out;
  }
  return null;
}

export function sanitizeMeta(
  meta?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean = sanitizeAuditValue(meta) as Record<string, unknown>;
  for (const k of Object.keys(clean)) {
    if (clean[k] === null) delete clean[k];
  }
  return Object.keys(clean).length ? clean : undefined;
}

export function sanitizeChanges(changes?: AuditChange[]): AuditChange[] {
  return (changes || [])
    .filter((c) => c && typeof c.field === 'string' && !isSecretKey(c.field))
    .slice(0, MAX_ARRAY)
    .map((c) => ({
      field: c.field,
      ...(c.label ? { label: c.label } : {}),
      before: sanitizeAuditValue(c.before),
      after: sanitizeAuditValue(c.after),
    }));
}

function normalizeForCompare(value: unknown): unknown {
  const v = sanitizeAuditValue(value);
  if (Array.isArray(v) && v.every((x) => typeof x !== 'object' || x === null)) {
    return (v as unknown[]).map(String).sort();
  }
  return v;
}

/** So sánh hai giá trị đã chuẩn hoá; mảng giá trị đơn so như tập hợp. */
export function auditValuesEqual(a: unknown, b: unknown): boolean {
  return (
    JSON.stringify(normalizeForCompare(a)) ===
    JSON.stringify(normalizeForCompare(b))
  );
}

/**
 * Tạo danh sách thay đổi cho các trường được khai báo, bỏ qua trường không đổi
 * và trường bí mật.
 */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: Array<{ key: string; label: string }>,
): AuditChange[] {
  const changes: AuditChange[] = [];
  for (const { key, label } of fields) {
    if (isSecretKey(key)) continue;
    if (!auditValuesEqual(before[key], after[key])) {
      changes.push({
        field: key,
        label,
        before: before[key],
        after: after[key],
      });
    }
  }
  return changes;
}
