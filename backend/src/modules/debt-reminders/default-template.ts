/** Starting template offered until an admin saves the first version. */
export const DEFAULT_TEMPLATE = {
  subject:
    '[Nhà sách Trường Thành] Thông báo công nợ – {:CUSTOMER_NAME:} – đến ngày {:REPORT_DATE:}',
  payBeforeDays: 7,
  cooldownDays: 3,
  internalCc: [] as string[],
  bodyHtml: [
    '<table style="width:100%;border-collapse:collapse;" cellpadding="0" cellspacing="0"><tbody>',
    '<tr><td style="border:1px solid #000;padding:6px;text-align:center;font-weight:bold;font-size:16px;">NHÀ SÁCH TRƯỜNG THÀNH</td></tr>',
    '<tr><td style="border:1px solid #000;padding:6px;text-align:center;font-weight:bold;font-size:18px;">GIẤY BÁO CÔNG NỢ<br><span style="font-size:14px;font-style:italic;font-weight:normal;">Tính đến ngày {:REPORT_DATE:}</span></td></tr>',
    '</tbody></table>',
    '<p>Kính gửi: <strong>{:CUSTOMER_NAME:}</strong></p>',
    '<p>Nhà sách Trường Thành trân trọng thông báo Quý đơn vị còn {:INVOICE_COUNT:} hóa đơn chưa thanh toán như sau:</p>',
    '{:DEBT_TABLE:}',
    '<p>Tổng còn nợ: <strong>{:TOTAL_REMAINING:} đ</strong> (trong đó đã quá hạn: {:TOTAL_OVERDUE:} đ).<br>Bằng chữ: <em>{:TOTAL_REMAINING_IN_WORDS:}</em>.</p>',
    '<p><strong><u>Lưu ý:</u></strong> Quý khách vui lòng thanh toán trước ngày {:PAY_BEFORE_DATE:}.</p>',
    '<p><strong>Thanh toán chuyển khoản:</strong><br>– Ngân hàng: {:BANK_NAME:}<br>– Số tài khoản: {:BANK_ACCOUNT_NUMBER:}<br>– Nội dung chuyển khoản: <strong>TT CONG NO {:CUSTOMER_REF:}</strong></p>',
    '<p>Nếu Quý khách đã thanh toán, xin bỏ qua thông báo này và gửi lại chứng từ để chúng tôi đối chiếu.</p>',
    '<p>Trân trọng,<br>{:SENDER_NAME:}</p>',
  ].join('\n'),
};

export const VARIABLE_LABELS: Record<string, { label: string; group: string }> =
  {
    CUSTOMER_NAME: { label: 'Tên trường / công ty', group: 'Khách hàng' },
    CUSTOMER_REF: {
      label: 'Mã tham chiếu khách (6 ký tự)',
      group: 'Khách hàng',
    },
    CUSTOMER_ADDRESS: { label: 'Địa chỉ', group: 'Khách hàng' },
    CUSTOMER_PHONE: { label: 'Số điện thoại', group: 'Khách hàng' },
    CONTACT_NAME: { label: 'Người liên hệ', group: 'Khách hàng' },
    DEBT_TABLE: { label: 'Bảng chi tiết hóa đơn còn nợ', group: 'Công nợ' },
    INVOICE_COUNT: { label: 'Số hóa đơn còn nợ', group: 'Công nợ' },
    TOTAL_REMAINING: { label: 'Tổng còn nợ', group: 'Công nợ' },
    TOTAL_OVERDUE: { label: 'Tổng đã quá hạn', group: 'Công nợ' },
    TOTAL_REMAINING_IN_WORDS: {
      label: 'Tổng còn nợ bằng chữ',
      group: 'Công nợ',
    },
    EARLIEST_DUE_DATE: { label: 'Hạn thanh toán sớm nhất', group: 'Công nợ' },
    PAY_BEFORE_DATE: { label: 'Hạn đề nghị thanh toán', group: 'Công nợ' },
    BANK_NAME: { label: 'Ngân hàng (cấu hình)', group: 'Thanh toán & gửi' },
    BANK_ACCOUNT_NUMBER: {
      label: 'Số tài khoản (cấu hình)',
      group: 'Thanh toán & gửi',
    },
    REPORT_DATE: { label: 'Ngày lập', group: 'Thanh toán & gửi' },
    SENDER_NAME: { label: 'Người gửi', group: 'Thanh toán & gửi' },
  };
