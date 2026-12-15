import * as ExcelJS from 'exceljs';

/**
 * XLS-02: Định nghĩa DÙNG CHUNG cho mọi file Excel tải xuống (file mẫu, file xuất)
 * và file nhập lên của các nghiệp vụ có import.
 *
 * Nguyên tắc:
 * - Một nghiệp vụ = một bộ cột duy nhất. File mẫu và file xuất dùng đúng bộ cột này,
 *   cùng thứ tự, cùng tiêu đề → file xuất có thể sửa rồi nhập lại.
 * - Mọi file đều có sheet dữ liệu `Du_Lieu` và sheet hướng dẫn `Huong_Dan`.
 * - Bộ đọc file (importer) vẫn chấp nhận tên sheet/tiêu đề cũ để không làm hỏng
 *   các file khách đã tải trước đây.
 *
 * File này chỉ chứa hằng số và hàm thuần (không DI) nên module nào cũng import được
 * mà không tạo phụ thuộc vòng.
 */

export const EXCEL_SHEETS = {
  DATA: 'Du_Lieu',
  GUIDE: 'Huong_Dan',
  CATEGORIES: 'Danh_Muc',
  EXTRA: 'Thong_Tin_Them',
} as const;

/** Tên sheet không phải dữ liệu (đã chuẩn hóa: chữ thường, bỏ ký tự đặc biệt). */
export const NON_DATA_SHEET_KEYS = [
  'huongdan',
  'huongdansudung',
  'guide',
  'instructions',
  'readme',
  'danhmuc',
  'danhsachdanhmuc',
  'thongtinthem',
];

export function isNonDataSheetName(name: string): boolean {
  const norm = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return NON_DATA_SHEET_KEYS.includes(norm);
}

/** Số dòng được gắn sẵn danh sách chọn (dropdown) trên sheet dữ liệu. */
export const EXCEL_VALIDATION_ROWS = 2000;

export type ExcelCellFormat = 'text' | 'money' | 'integer';

export interface ExcelColumnSpec {
  key: string;
  /** Tiêu đề dòng 1 — dùng y hệt cho file mẫu, file xuất và bộ đọc. */
  header: string;
  width: number;
  required: boolean;
  format: ExcelCellFormat;
  /** Mô tả định dạng hiển thị trên sheet hướng dẫn. */
  formatLabel: string;
  rule: string;
  example: string;
  /** Giá trị hợp lệ → tạo dropdown trên sheet dữ liệu. */
  allowedValues?: string[];
}

export interface ExcelFormSpec {
  code: string;
  title: string;
  version: string;
  columns: ExcelColumnSpec[];
}

export const PRODUCT_STATUS_LABELS = {
  ACTIVE: 'Đang bán',
  INACTIVE: 'Ngừng bán',
} as const;

export const SUPPLIER_STATUS_LABELS = {
  ACTIVE: 'Đang hợp tác',
  INACTIVE: 'Ngừng hợp tác',
} as const;

export const YES_NO_LABELS = { YES: 'Có', NO: 'Không' } as const;

// ---------------------------------------------------------------------------
// 1. Sản phẩm
// ---------------------------------------------------------------------------
export const PRODUCT_FORM: ExcelFormSpec = {
  code: 'TT-SAN-PHAM',
  title: 'Danh mục sản phẩm',
  version: '2.0',
  columns: [
    {
      key: 'name',
      header: 'Tên sản phẩm (*)',
      width: 38,
      required: true,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Tên đầy đủ của sản phẩm.',
      example: 'Bút bi Thiên Long TL-027 (Mực xanh)',
    },
    {
      key: 'sku',
      header: 'Mã SKU (*)',
      width: 20,
      required: true,
      format: 'text',
      formatLabel: 'Chữ (giữ số 0 ở đầu)',
      rule: 'Mã duy nhất của sản phẩm, không trùng trong file. Không dùng ký tự = + - @ ở đầu.',
      example: 'TL-027-XANH',
    },
    {
      key: 'category',
      header: 'Danh mục (*)',
      width: 26,
      required: true,
      format: 'text',
      formatLabel: 'Chọn từ danh sách',
      rule: 'Chọn trong danh sách thả xuống (lấy từ sheet Danh_Muc). Nhập tên mới nếu cần, hệ thống sẽ cảnh báo.',
      example: 'Văn phòng phẩm',
    },
    {
      key: 'price',
      header: 'Giá bán (*)',
      width: 16,
      required: true,
      format: 'money',
      formatLabel: 'Số nguyên, đơn vị đồng',
      rule: 'Giá bán lẻ ≥ 0. Chỉ nhập số, không gõ "đ", dấu chấm hay dấu phẩy.',
      example: '5000',
    },
    {
      key: 'discountPrice',
      header: 'Giá khuyến mãi',
      width: 16,
      required: false,
      format: 'money',
      formatLabel: 'Số nguyên, đơn vị đồng',
      rule: 'Để trống hoặc 0 nếu không giảm giá. Không được lớn hơn Giá bán.',
      example: '4500',
    },
    {
      key: 'stock',
      header: 'Tồn kho',
      width: 12,
      required: false,
      format: 'integer',
      formatLabel: 'Số nguyên ≥ 0',
      rule: 'Chỉ dùng khi tạo sản phẩm MỚI: là số tồn đầu kỳ. Với sản phẩm đã có, tồn kho không thay đổi qua file này (điều chỉnh tại màn Kho hàng).',
      example: '200',
    },
    {
      key: 'unit',
      header: 'Đơn vị tính',
      width: 13,
      required: false,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Ví dụ: cuốn, cây, hộp, bộ, ram. Để trống = "cái".',
      example: 'cây',
    },
    {
      key: 'brand',
      header: 'Thương hiệu / Tác giả',
      width: 24,
      required: false,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Tên thương hiệu, nhà sản xuất hoặc tác giả sách.',
      example: 'Thiên Long',
    },
    {
      key: 'status',
      header: 'Trạng thái',
      width: 14,
      required: false,
      format: 'text',
      formatLabel: 'Chọn từ danh sách',
      rule: 'Đang bán hoặc Ngừng bán. Để trống = Đang bán.',
      example: PRODUCT_STATUS_LABELS.ACTIVE,
      allowedValues: [
        PRODUCT_STATUS_LABELS.ACTIVE,
        PRODUCT_STATUS_LABELS.INACTIVE,
      ],
    },
    {
      key: 'isFeatured',
      header: 'Nổi bật',
      width: 11,
      required: false,
      format: 'text',
      formatLabel: 'Chọn từ danh sách',
      rule: 'Có = ghim ở mục nổi bật trang chủ. Để trống = Không.',
      example: YES_NO_LABELS.NO,
      allowedValues: [YES_NO_LABELS.YES, YES_NO_LABELS.NO],
    },
    {
      key: 'images',
      header: 'Link hình ảnh',
      width: 40,
      required: false,
      format: 'text',
      formatLabel: 'Đường dẫn https://',
      rule: 'Nhiều ảnh thì cách nhau bằng dấu phẩy. Ảnh đầu tiên là ảnh đại diện.',
      example: 'https://res.cloudinary.com/.../but-tl027.jpg',
    },
    {
      key: 'description',
      header: 'Mô tả sản phẩm',
      width: 48,
      required: false,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Mô tả, đặc điểm hoặc thông số của sản phẩm.',
      example: 'Bút bi đầu bấm 0.5mm, mực đậm, phù hợp học sinh và văn phòng.',
    },
  ],
};

// ---------------------------------------------------------------------------
// 2. Nhà cung cấp
// ---------------------------------------------------------------------------
export const SUPPLIER_FORM: ExcelFormSpec = {
  code: 'TT-NHA-CUNG-CAP',
  title: 'Danh sách nhà cung cấp',
  version: '2.0',
  columns: [
    {
      key: 'code',
      header: 'Mã NCC (*)',
      width: 16,
      required: true,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Mã duy nhất, không trùng trong file. Mã đã có trong hệ thống → cập nhật thông tin nhà cung cấp đó.',
      example: 'NCC-0001',
    },
    {
      key: 'name',
      header: 'Tên nhà cung cấp (*)',
      width: 36,
      required: true,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Tên công ty / cửa hàng cung cấp.',
      example: 'Công ty CP Tập đoàn Thiên Long',
    },
    {
      key: 'contactPerson',
      header: 'Người liên hệ',
      width: 22,
      required: false,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Họ tên người phụ trách.',
      example: 'Nguyễn Văn A',
    },
    {
      key: 'phone',
      header: 'Số điện thoại (*)',
      width: 17,
      required: true,
      format: 'text',
      formatLabel: 'Chữ (giữ số 0 ở đầu)',
      rule: 'Số điện thoại liên hệ chính.',
      example: '0901234567',
    },
    {
      key: 'email',
      header: 'Email',
      width: 28,
      required: false,
      format: 'text',
      formatLabel: 'Địa chỉ email',
      rule: 'Để trống nếu không có (không ghi "-").',
      example: 'lienhe@thienlong.vn',
    },
    {
      key: 'address',
      header: 'Địa chỉ',
      width: 36,
      required: false,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Địa chỉ giao dịch.',
      example: 'TP. Hồ Chí Minh',
    },
    {
      key: 'taxCode',
      header: 'Mã số thuế',
      width: 16,
      required: false,
      format: 'text',
      formatLabel: 'Chữ (giữ số 0 ở đầu)',
      rule: 'Mã số thuế doanh nghiệp.',
      example: '0301234567',
    },
    {
      key: 'status',
      header: 'Trạng thái',
      width: 16,
      required: false,
      format: 'text',
      formatLabel: 'Chọn từ danh sách',
      rule: 'Đang hợp tác hoặc Ngừng hợp tác. Để trống = giữ nguyên (NCC mới: Đang hợp tác).',
      example: SUPPLIER_STATUS_LABELS.ACTIVE,
      allowedValues: [
        SUPPLIER_STATUS_LABELS.ACTIVE,
        SUPPLIER_STATUS_LABELS.INACTIVE,
      ],
    },
    {
      key: 'notes',
      header: 'Ghi chú',
      width: 30,
      required: false,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Ghi chú nội bộ.',
      example: 'Giao hàng thứ 2 và thứ 5',
    },
  ],
};

// ---------------------------------------------------------------------------
// 3. Tồn kho đầu kỳ
// ---------------------------------------------------------------------------
export const OPENING_STOCK_FORM: ExcelFormSpec = {
  code: 'TT-TON-DAU-KY',
  title: 'Tồn kho đầu kỳ',
  version: '2.0',
  columns: [
    {
      key: 'sku',
      header: 'Mã SKU (*)',
      width: 20,
      required: true,
      format: 'text',
      formatLabel: 'Chữ (giữ số 0 ở đầu)',
      rule: 'SKU phải đã có trong hệ thống (tạo sản phẩm trước). Không trùng trong file.',
      example: 'GIAY-A4-001',
    },
    {
      key: 'productName',
      header: 'Tên sản phẩm',
      width: 36,
      required: false,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Chỉ để đối chiếu, hệ thống không dùng cột này để cập nhật tên.',
      example: 'Giấy A4 Double A 70gsm',
    },
    {
      key: 'openingStock',
      header: 'Tồn đầu kỳ (*)',
      width: 16,
      required: true,
      format: 'integer',
      formatLabel: 'Số nguyên ≥ 0',
      rule: 'Số lượng nhập vào kho. Mỗi lần nhập file là một phiếu nhập mới, không nhập lại cùng một file.',
      example: '100',
    },
    {
      key: 'unitCost',
      header: 'Giá vốn nhập (*)',
      width: 16,
      required: true,
      format: 'money',
      formatLabel: 'Số, đơn vị đồng',
      rule: 'Giá vốn của 1 đơn vị, ≥ 0.',
      example: '75000',
    },
    {
      key: 'unit',
      header: 'Đơn vị tính',
      width: 13,
      required: false,
      format: 'text',
      formatLabel: 'Chữ',
      rule: 'Chỉ để đối chiếu.',
      example: 'ram',
    },
  ],
};

// ---------------------------------------------------------------------------
// Hàm dựng workbook dùng chung
// ---------------------------------------------------------------------------
const COLOR = {
  required: 'FFDC2626',
  requiredBorder: 'FF991B1B',
  optional: 'FF475569',
  border: 'FFE2E8F0',
  zebra: 'FFF8FAFC',
  section: 'FFF1F5F9',
  white: 'FFFFFFFF',
  title: 'FF0F172A',
  muted: 'FF64748B',
};

const FONT = 'Segoe UI';

const thinBorder = (): Partial<ExcelJS.Borders> => ({
  top: { style: 'thin', color: { argb: COLOR.border } },
  left: { style: 'thin', color: { argb: COLOR.border } },
  bottom: { style: 'thin', color: { argb: COLOR.border } },
  right: { style: 'thin', color: { argb: COLOR.border } },
});

export function columnLetter(index: number): string {
  let n = index;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function numFmtOf(format: ExcelCellFormat): string {
  return format === 'text' ? '@' : '#,##0';
}

type DataValidationHost = {
  dataValidations: { add(address: string, v: ExcelJS.DataValidation): void };
};

export function newWorkbook(): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Trường Thành Bookstore';
  workbook.lastModifiedBy = 'Trường Thành Bookstore';
  workbook.created = new Date();
  return workbook;
}

/**
 * Tạo sheet dữ liệu `Du_Lieu` theo đúng bộ cột của nghiệp vụ:
 * tiêu đề (cột bắt buộc màu đỏ, cột tùy chọn màu xám), định dạng ô,
 * cố định dòng tiêu đề và danh sách chọn cho các cột có giá trị cố định.
 */
export function addDataSheet(
  workbook: ExcelJS.Workbook,
  form: ExcelFormSpec,
  options: {
    /** Danh sách chọn cho cột theo key, ví dụ category → tham chiếu sheet Danh_Muc. */
    listFormulas?: Record<string, string>;
    validationRows?: number;
  } = {},
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(EXCEL_SHEETS.DATA, {
    views: [{ state: 'frozen', ySplit: 1, showGridLines: true }],
  });

  sheet.columns = form.columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  form.columns.forEach((c, idx) => {
    sheet.getColumn(idx + 1).numFmt = numFmtOf(c.format);
  });

  const headerRow = sheet.getRow(1);
  headerRow.height = 30;
  form.columns.forEach((c, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.numFmt = '@';
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: c.required ? COLOR.required : COLOR.optional },
    };
    cell.font = {
      name: FONT,
      bold: true,
      color: { argb: COLOR.white },
      size: 11,
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
    cell.border = {
      ...thinBorder(),
      bottom: { style: 'medium', color: { argb: COLOR.requiredBorder } },
    };
    cell.note = `${c.required ? 'BẮT BUỘC' : 'Tùy chọn'} · ${c.formatLabel}\n${c.rule}`;
  });

  const lastRow = Math.max(options.validationRows ?? 0, EXCEL_VALIDATION_ROWS);
  const host = sheet as unknown as DataValidationHost;
  form.columns.forEach((c, idx) => {
    const letter = columnLetter(idx + 1);
    const range = `${letter}2:${letter}${lastRow}`;
    const listFormula = options.listFormulas?.[c.key];
    if (c.allowedValues?.length) {
      host.dataValidations.add(range, {
        type: 'list',
        allowBlank: true,
        formulae: [`"${c.allowedValues.join(',')}"`],
        showErrorMessage: true,
        errorStyle: 'stop',
        errorTitle: 'Giá trị không hợp lệ',
        error: `Chỉ chọn: ${c.allowedValues.join(' / ')}`,
      });
    } else if (listFormula) {
      host.dataValidations.add(range, {
        type: 'list',
        allowBlank: true,
        formulae: [listFormula],
        showErrorMessage: true,
        // Cho phép nhập tên mới nhưng cảnh báo để người nhập kiểm tra lại.
        errorStyle: 'warning',
        errorTitle: 'Không có trong danh sách',
        error:
          'Giá trị chưa có trong danh sách. Bấm Yes để giữ, No để chọn lại.',
      });
    } else if (c.format !== 'text') {
      host.dataValidations.add(range, {
        type: c.format === 'integer' ? 'whole' : 'decimal',
        operator: 'greaterThanOrEqual',
        allowBlank: true,
        formulae: [0],
        showErrorMessage: true,
        errorStyle: 'stop',
        errorTitle: 'Số không hợp lệ',
        error:
          c.format === 'integer'
            ? 'Nhập số nguyên ≥ 0, không gõ chữ hay dấu phân cách.'
            : 'Nhập số ≥ 0, không gõ "đ", dấu chấm hay dấu phẩy.',
      });
    }
  });

  return sheet;
}

/** Ghi dòng dữ liệu vào sheet `Du_Lieu` với kiểu viền/so le thống nhất. */
export function addDataRows(
  sheet: ExcelJS.Worksheet,
  form: ExcelFormSpec,
  rows: Record<string, unknown>[],
): void {
  rows.forEach((data, idx) => {
    const row = sheet.addRow(data);
    row.height = 20;
    form.columns.forEach((c, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.numFmt = numFmtOf(c.format);
      cell.alignment = { vertical: 'middle', wrapText: false };
      cell.border = thinBorder();
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLOR.zebra },
        };
      }
    });
  });
}

/**
 * Sheet `Danh_Muc`: danh mục đang có trong hệ thống. Trả về công thức tham chiếu
 * cột tên để làm danh sách chọn cho cột "Danh mục" trên sheet dữ liệu.
 */
export function addCategorySheet(
  workbook: ExcelJS.Workbook,
  categories: { name: string; slug?: string; description?: string }[],
): string | undefined {
  const sheet = workbook.addWorksheet(EXCEL_SHEETS.CATEGORIES, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = [
    { header: 'Tên danh mục', key: 'name', width: 34 },
    { header: 'Mã định danh (slug)', key: 'slug', width: 30 },
    { header: 'Mô tả', key: 'description', width: 48 },
  ];
  const header = sheet.getRow(1);
  header.height = 26;
  header.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: COLOR.optional },
    };
    cell.font = {
      name: FONT,
      bold: true,
      color: { argb: COLOR.white },
      size: 11,
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  categories.forEach((c) => {
    const row = sheet.addRow({
      name: c.name,
      slug: c.slug || '',
      description: c.description || '',
    });
    row.eachCell((cell) => {
      cell.border = thinBorder();
    });
  });
  if (categories.length === 0) return undefined;
  return `${EXCEL_SHEETS.CATEGORIES}!$A$2:$A$${categories.length + 1}`;
}

export interface GuideContent {
  /** Mục đích file, hiển thị ngay dưới tiêu đề. */
  purpose: string;
  steps: string[];
  notes: string[];
  /** Thời điểm xuất (chỉ với file xuất dữ liệu). */
  exportedAt?: Date;
  rowCount?: number;
}

/** Sheet `Huong_Dan`: các bước thao tác, bảng mô tả từng cột và lưu ý nghiệp vụ. */
export function addGuideSheet(
  workbook: ExcelJS.Workbook,
  form: ExcelFormSpec,
  content: GuideContent,
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(EXCEL_SHEETS.GUIDE, {
    views: [{ showGridLines: false }],
  });
  sheet.columns = [
    { key: 'a', width: 8 },
    { key: 'b', width: 26 },
    { key: 'c', width: 12 },
    { key: 'd', width: 24 },
    { key: 'e', width: 64 },
    { key: 'f', width: 34 },
  ];

  const title = sheet.addRow([
    `HƯỚNG DẪN SỬ DỤNG FILE EXCEL — ${form.title.toUpperCase()}`,
  ]);
  sheet.mergeCells(`A${title.number}:F${title.number}`);
  title.height = 30;
  title.getCell(1).font = {
    name: FONT,
    bold: true,
    size: 15,
    color: { argb: COLOR.title },
  };
  title.getCell(1).alignment = { vertical: 'middle' };

  const metaParts = [
    `Mã mẫu: ${form.code}`,
    `Phiên bản: ${form.version}`,
    `Sheet nhập liệu: ${EXCEL_SHEETS.DATA}`,
  ];
  if (content.exportedAt) {
    metaParts.push(
      `Xuất lúc: ${content.exportedAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
    );
  }
  if (content.rowCount !== undefined)
    metaParts.push(`Số dòng: ${content.rowCount}`);
  const meta = sheet.addRow([metaParts.join('   ·   ')]);
  sheet.mergeCells(`A${meta.number}:F${meta.number}`);
  meta.getCell(1).font = { name: FONT, size: 10, color: { argb: COLOR.muted } };

  const purpose = sheet.addRow([content.purpose]);
  sheet.mergeCells(`A${purpose.number}:F${purpose.number}`);
  purpose.getCell(1).font = { name: FONT, size: 11 };
  purpose.getCell(1).alignment = { wrapText: true, vertical: 'top' };
  purpose.height = 34;

  const addSection = (label: string) => {
    sheet.addRow([]);
    const r = sheet.addRow([label]);
    sheet.mergeCells(`A${r.number}:F${r.number}`);
    r.height = 24;
    const cell = r.getCell(1);
    cell.font = {
      name: FONT,
      bold: true,
      size: 12,
      color: { argb: COLOR.title },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: COLOR.section },
    };
    cell.alignment = { vertical: 'middle' };
  };

  addSection('A. CÁC BƯỚC THỰC HIỆN');
  content.steps.forEach((s, i) => {
    const r = sheet.addRow([`${i + 1}.`, s]);
    sheet.mergeCells(`B${r.number}:F${r.number}`);
    r.getCell(1).alignment = { horizontal: 'right', vertical: 'top' };
    r.getCell(2).alignment = { wrapText: true, vertical: 'top' };
    r.font = { name: FONT, size: 11 };
    r.height = s.length > 110 ? 32 : 18;
  });

  addSection(`B. MÔ TẢ TỪNG CỘT TRÊN SHEET ${EXCEL_SHEETS.DATA}`);
  const th = sheet.addRow([
    'Cột',
    'Tên cột',
    'Bắt buộc',
    'Định dạng',
    'Quy tắc',
    'Ví dụ',
  ]);
  th.height = 24;
  th.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: COLOR.optional },
    };
    cell.font = {
      name: FONT,
      bold: true,
      color: { argb: COLOR.white },
      size: 11,
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder();
  });
  form.columns.forEach((c, idx) => {
    const r = sheet.addRow([
      columnLetter(idx + 1),
      c.header,
      c.required ? 'Bắt buộc' : 'Tùy chọn',
      c.allowedValues?.length ? c.allowedValues.join(' / ') : c.formatLabel,
      c.rule,
      c.example,
    ]);
    r.height = c.rule.length > 75 ? 34 : 20;
    r.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = thinBorder();
      cell.font = { name: FONT, size: 10 };
      cell.alignment = {
        vertical: 'top',
        wrapText: true,
        horizontal: col === 1 || col === 3 ? 'center' : 'left',
      };
      // Ô ví dụ có thể bắt đầu bằng số 0 → luôn lưu dạng chữ.
      cell.numFmt = '@';
    });
    if (c.required) {
      r.getCell(3).font = {
        name: FONT,
        size: 10,
        bold: true,
        color: { argb: COLOR.required },
      };
    }
  });

  addSection('C. LƯU Ý');
  content.notes.forEach((n) => {
    const r = sheet.addRow(['•', n]);
    sheet.mergeCells(`B${r.number}:F${r.number}`);
    r.getCell(1).alignment = { horizontal: 'right', vertical: 'top' };
    r.getCell(2).alignment = { wrapText: true, vertical: 'top' };
    r.font = { name: FONT, size: 11 };
    r.height = n.length > 110 ? 32 : 18;
  });

  return sheet;
}

/** Lưu ý chung áp dụng cho mọi file nhập. */
export const COMMON_IMPORT_NOTES = [
  'Chỉ nhập dữ liệu trên sheet Du_Lieu, giữ nguyên dòng tiêu đề (dòng 1). Không đổi tên sheet, không chèn thêm dòng tiêu đề phụ.',
  'Cột có dấu (*) và tiêu đề màu đỏ là bắt buộc. Có thể đổi thứ tự cột nhưng không đổi tên cột.',
  'Lưu file dạng .xlsx, dung lượng tối đa 10MB, tối đa 5.000 dòng dữ liệu.',
  "Không bắt đầu nội dung ô bằng ký tự = + - @ (hệ thống tự thêm dấu ' để chống chèn công thức).",
  'Dòng trống hoàn toàn sẽ được bỏ qua.',
];

/** Chống chèn công thức khi ghi chuỗi ra Excel; null/undefined → ô trống (không ghi "-"). */
export function sanitizeExcelText(
  val: string | number | null | undefined,
): string {
  if (val === null || val === undefined) return '';
  const text = String(val).trim();
  return /^[=+\-@|\t\r]/.test(text) ? `'${text}` : text;
}

export const SUPPLIER_IMPORT_STEPS = [
  'Nhập mỗi nhà cung cấp trên một dòng của sheet Du_Lieu, bắt đầu từ dòng 2. Rê chuột vào ô tiêu đề để xem quy tắc của cột.',
  'Cột Trạng thái: bấm vào ô để chọn Đang hợp tác / Ngừng hợp tác.',
  'Lưu file (.xlsx) rồi tải lên ở chức năng nhập nhà cung cấp. Hệ thống kiểm tra toàn bộ file và báo lỗi theo từng dòng trước khi ghi.',
  'Sửa các dòng lỗi (có thể tải danh sách lỗi dạng Excel) rồi tải lên lại.',
];

export const SUPPLIER_IMPORT_NOTES = [
  'Mã NCC đã có trong hệ thống: thông tin của nhà cung cấp đó được CẬP NHẬT theo file. Ô tùy chọn để trống thì giữ nguyên dữ liệu cũ.',
  'Mã NCC mới: tạo nhà cung cấp mới.',
  'Không xóa nhà cung cấp qua file. Xóa dòng trong file không làm xóa dữ liệu trên hệ thống.',
];

export const OPENING_STOCK_IMPORT_STEPS = [
  'Tạo sản phẩm trước (màn Sản phẩm), sau đó nhập mỗi SKU một dòng trên sheet Du_Lieu.',
  'Lưu file (.xlsx) rồi tải lên ở chức năng nhập tồn đầu kỳ. Hệ thống kiểm tra toàn bộ file và báo lỗi theo từng dòng trước khi ghi.',
  'Sửa các dòng lỗi rồi tải lên lại.',
];

export const OPENING_STOCK_IMPORT_NOTES = [
  'Mỗi dòng hợp lệ tạo một phiếu nhập kho. KHÔNG nhập lại cùng một file, nếu không tồn kho sẽ bị cộng hai lần (hệ thống cảnh báo khi phát hiện file trùng).',
  'SKU chưa có trong hệ thống sẽ báo lỗi, không tự tạo sản phẩm.',
];
