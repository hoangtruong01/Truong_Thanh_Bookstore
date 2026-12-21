/**
 * DI-12-COMPAT — audit CHỈ ĐỌC các số tiền VND đã lưu nhưng không phải số nguyên.
 *
 * Phạm vi: trường tiền "cuối" (giá bán, tổng, chiết khấu, đã thu/chi, công nợ, số dư).
 * Cố ý KHÔNG kiểm tra:
 *  - `costPrice` (giá vốn bình quân gia quyền được phép lẻ),
 *  - `netUnitPrice` (giá trị trung gian để phân bổ hoàn trả, xem DI-12-RND),
 *  - các tỷ lệ % và số lượng.
 */

export interface MoneyArrayField {
  /** Đường dẫn mảng nhúng, vd. `items`. */
  path: string;
  fields: string[];
}

export interface MoneyCollectionDef {
  /** Tên model Mongoose đã đăng ký trên connection. */
  model: string;
  scalarFields: string[];
  arrayFields: MoneyArrayField[];
}

export const NON_INTEGER_MONEY_DEFS: MoneyCollectionDef[] = [
  {
    model: 'Order',
    scalarFields: [
      'subtotal',
      'shippingFee',
      'discount',
      'total',
      'refundAmount',
      'totalRefundedAmount',
      'loyaltyDiscount',
    ],
    arrayFields: [
      { path: 'items', fields: ['price'] },
      { path: 'refundHistory', fields: ['amount'] },
    ],
  },
  {
    model: 'POSOrder',
    scalarFields: [
      'subtotal',
      'discountAmount',
      'totalDiscountAmount',
      'finalAmount',
      'cashGiven',
      'changeGiven',
      'paidAmount',
    ],
    arrayFields: [
      {
        path: 'items',
        fields: [
          'unitPrice',
          'discount',
          'lineTotal',
          'allocatedOrderDiscount',
          'effectiveLineTotal',
        ],
      },
      {
        path: 'refundHistory',
        fields: ['totalRefundAmount', 'debtReliefAmount', 'cashRefundAmount'],
      },
      { path: 'paymentMovements', fields: ['amount'] },
    ],
  },
  {
    model: 'Product',
    scalarFields: ['price', 'discountPrice', 'wholesalePrice'],
    arrayFields: [],
  },
  { model: 'CashEntry', scalarFields: ['amount'], arrayFields: [] },
  {
    model: 'CashAccount',
    scalarFields: ['openingBalance', 'currentBalance'],
    arrayFields: [],
  },
  {
    model: 'CustomerReceivable',
    scalarFields: [
      'totalAmount',
      'paidAmount',
      'remainingAmount',
      'creditLimit',
    ],
    arrayFields: [{ path: 'collectionHistory', fields: ['amount'] }],
  },
  {
    model: 'SupplierPayable',
    scalarFields: ['totalAmount', 'paidAmount', 'remainingAmount'],
    arrayFields: [{ path: 'paymentHistory', fields: ['amount'] }],
  },
];

/** Các trường có thể dùng làm nhãn cho mẫu bản ghi (chiếu, không lộ dữ liệu khác). */
export const SAMPLE_LABEL_FIELDS = [
  'invoiceCode',
  'orderCode',
  'orderNumber',
  'entryCode',
  'sku',
  'code',
  'name',
];

type Expr = Record<string, unknown>;

/** Biểu thức: giá trị là số và có phần lẻ. null/thiếu/không phải số → false. */
export function nonIntegerExpr(valueExpr: unknown): Expr {
  return {
    $let: {
      vars: { v: valueExpr },
      in: {
        $and: [{ $isNumber: '$$v' }, { $ne: ['$$v', { $trunc: ['$$v', 0] }] }],
      },
    },
  };
}

/** Biểu thức: có ít nhất một phần tử của mảng mà `field` lẻ. */
export function arrayNonIntegerExpr(path: string, field: string): Expr {
  return {
    $anyElementTrue: [
      {
        $map: {
          input: { $ifNull: [`$${path}`, []] },
          as: 'el',
          in: nonIntegerExpr(`$$el.${field}`),
        },
      },
    ],
  };
}

/** Khoá báo cáo cho từng trường: `total`, `items.lineTotal`. */
export function fieldKeys(def: MoneyCollectionDef): string[] {
  return [
    ...def.scalarFields,
    ...def.arrayFields.flatMap((a) => a.fields.map((f) => `${a.path}.${f}`)),
  ];
}

function fieldExpr(key: string, def: MoneyCollectionDef): Expr {
  const arr = def.arrayFields.find((a) => key.startsWith(`${a.path}.`));
  if (arr) return arrayNonIntegerExpr(arr.path, key.slice(arr.path.length + 1));
  return nonIntegerExpr(`$${key}`);
}

/**
 * Pipeline đếm theo trường, một lần quét: `{ _id: null, scanned, any, f0, f1, ... }`.
 * Khoá `fN` theo thứ tự `fieldKeys(def)` (tên trường có dấu chấm không dùng làm khoá $group).
 */
export function buildCountPipeline(def: MoneyCollectionDef): Expr[] {
  const keys = fieldKeys(def);
  const group: Expr = { _id: null, scanned: { $sum: 1 } };
  keys.forEach((k, i) => {
    group[`f${i}`] = { $sum: { $cond: [fieldExpr(k, def), 1, 0] } };
  });
  group.any = {
    $sum: { $cond: [{ $or: keys.map((k) => fieldExpr(k, def)) }, 1, 0] },
  };
  return [{ $group: group }];
}

/** Pipeline lấy tối đa `limit` bản ghi mẫu (chỉ _id + nhãn). */
export function buildSamplePipeline(
  def: MoneyCollectionDef,
  limit: number,
): Expr[] {
  const keys = fieldKeys(def);
  const project: Expr = { _id: 1 };
  for (const f of SAMPLE_LABEL_FIELDS) project[f] = 1;
  return [
    { $match: { $expr: { $or: keys.map((k) => fieldExpr(k, def)) } } },
    { $limit: limit },
    { $project: project },
  ];
}

export interface NonIntegerMoneyCollectionResult {
  model: string;
  available: boolean;
  scanned: number;
  documentsWithNonInteger: number;
  byField: Record<string, number>;
  samples: Array<{ id: string; label: string | null }>;
}

/** Chuyển kết quả $group thô thành báo cáo theo tên trường. */
export function summarizeCounts(
  def: MoneyCollectionDef,
  row: Record<string, number> | undefined,
  samples: Array<Record<string, unknown>>,
): NonIntegerMoneyCollectionResult {
  const keys = fieldKeys(def);
  const byField: Record<string, number> = {};
  keys.forEach((k, i) => {
    const n = Number(row?.[`f${i}`] || 0);
    if (n > 0) byField[k] = n;
  });
  return {
    model: def.model,
    available: true,
    scanned: Number(row?.scanned || 0),
    documentsWithNonInteger: Number(row?.any || 0),
    byField,
    samples: samples.map((s) => {
      const labelField = SAMPLE_LABEL_FIELDS.find(
        (f) => typeof s[f] === 'string' && s[f] !== '',
      );
      return {
        id: String(s._id),
        label: labelField ? String(s[labelField]) : null,
      };
    }),
  };
}

export const NON_INTEGER_MONEY_DEFINITION =
  'DI-12-COMPAT: đếm bản ghi có số tiền VND lưu dạng số lẻ (giá trị là số và khác phần nguyên). ' +
  'Không kiểm tra giá vốn bình quân (costPrice), netUnitPrice, tỷ lệ % và số lượng. Chỉ đọc; không sửa dữ liệu.';

export const NON_INTEGER_MONEY_LIMITATIONS = [
  'Quét toàn bộ collection (không dùng index) — chạy ngoài giờ cao điểm.',
  'Chỉ báo số lượng và tối đa vài bản ghi mẫu (mã/tên); không trả giá trị tiền hay dữ liệu khách hàng.',
  'Sửa dữ liệu (làm tròn) là thay đổi S3: cần chủ cửa hàng duyệt danh sách, backup và kế hoạch rollback trước.',
  'Model chưa được đăng ký trên kết nối sẽ báo available = false thay vì lỗi.',
];
