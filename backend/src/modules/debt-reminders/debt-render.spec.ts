import {
  amountInWords,
  cleanSubject,
  debtFingerprint,
  escapeHtml,
  formatVnd,
  formatVnDate,
  overdueDays,
  renderDebtTable,
  renderVariables,
  sanitizeTemplateHtml,
  TEMPLATE_VARIABLES,
  TemplateVariable,
  unknownVariables,
} from './debt-render';

const values = (over: Partial<Record<TemplateVariable, string>> = {}) =>
  Object.fromEntries(
    TEMPLATE_VARIABLES.map((v) => [v, over[v] ?? `<${v}>`]),
  ) as Record<TemplateVariable, string>;

describe('debt-render', () => {
  it('amount in Vietnamese words', () => {
    expect(amountInWords(0)).toBe('Không đồng');
    expect(amountInWords(62_300_000)).toBe(
      'Sáu mươi hai triệu ba trăm nghìn đồng',
    );
    expect(amountInWords(1_005_000)).toBe(
      'Một triệu không trăm lẻ năm nghìn đồng',
    );
    expect(amountInWords(21_015)).toBe(
      'Hai mươi mốt nghìn không trăm mười lăm đồng',
    );
    expect(amountInWords(1_000_000_000)).toBe('Một tỷ đồng');
    expect(amountInWords(125)).toBe('Một trăm hai mươi lăm đồng');
    expect(amountInWords(14)).toBe('Mười bốn đồng');
    expect(amountInWords(24)).toBe('Hai mươi tư đồng');
  });

  it('VND and Vietnam dates', () => {
    expect(formatVnd(62_300_000)).toBe('62.300.000');
    expect(formatVnd(999)).toBe('999');
    // 17:30 UTC = 00:30 next day in Vietnam.
    expect(formatVnDate(new Date('2026-12-21T17:30:00Z'))).toBe('22/12/2026');
    const now = new Date('2026-12-22T02:00:00Z');
    expect(overdueDays(new Date('2026-12-21T16:59:00Z'), now)).toBe(1); // 21/12 VN
    expect(overdueDays(new Date('2026-12-21T17:00:00Z'), now)).toBe(0); // 22/12 VN
    expect(overdueDays(new Date('2027-01-05T00:00:00Z'), now)).toBe(0);
  });

  it('sanitiser keeps tables and styles, removes scripts, handlers and unsafe links', () => {
    const out = sanitizeTemplateHtml(
      '<table style="width:100%;border-collapse:collapse" onclick="x()"><tr><td colspan="2" style="border:1px solid #000;color:red">A</td></tr></table>' +
        '<script>alert(1)</script><img src="javascript:alert(1)"><img src="https://cdn.example/logo.png" onerror="x()">' +
        '<a href="javascript:alert(1)">x</a><iframe src="https://evil"></iframe><p style="position:fixed;background:url(javascript:x)">p</p>',
    );
    expect(out).toContain(
      '<table style="width:100%;border-collapse:collapse">',
    );
    expect(out).toContain('colspan="2"');
    expect(out).toContain('border:1px solid #000');
    expect(out).not.toMatch(
      /script|onclick|onerror|iframe|javascript|position/i,
    );
    expect(out).toContain('src="https://cdn.example/logo.png"');
  });

  it('variables are HTML-escaped; DEBT_TABLE inserted as generated HTML; subject is text', () => {
    const html = renderVariables(
      '<p>{:CUSTOMER_NAME:}</p>{:DEBT_TABLE:}{:UNKNOWN:}',
      values({
        CUSTOMER_NAME: '<img src=x onerror=alert(1)>',
        DEBT_TABLE: '<table></table>',
      }),
      'html',
    );
    expect(html).toBe(
      '<p>&lt;img src=x onerror=alert(1)&gt;</p><table></table>{:UNKNOWN:}',
    );
    const subject = renderVariables(
      'Công nợ {:CUSTOMER_NAME:} {:DEBT_TABLE:}',
      values({ CUSTOMER_NAME: 'A & B\r\nBcc: x@y' }),
      'text',
    );
    expect(subject).toBe('Công nợ A & B Bcc: x@y ');
    expect(cleanSubject('A &amp; B <b>x</b>\nY')).toBe('A & B x Y');
  });

  it('unknown variables are reported', () => {
    expect(
      unknownVariables('{:CUSTOMER_NAME:} {:TOTAL_DEBT:} {:TOTAL_DEBT:}'),
    ).toEqual(['TOTAL_DEBT']);
  });

  it('debt table escapes invoice codes and totals the remaining amount', () => {
    const now = new Date('2026-12-22T02:00:00Z');
    const t = renderDebtTable(
      [
        {
          invoiceCode: 'HD<1>',
          purchasedAt: null,
          dueDate: new Date('2026-12-01T00:00:00Z'),
          totalAmount: 10_000,
          paidAmount: 2_500,
          remainingAmount: 7_500,
        },
      ],
      now,
    );
    expect(t).toContain('HD&lt;1&gt;');
    expect(t).toContain('>7.500<');
    expect(t).toContain('>21<'); // overdue days
    expect(escapeHtml(`"'`)).toBe('&quot;&#39;');
  });

  it('fingerprint changes with amount, receivable set or template version', () => {
    const a = debtFingerprint(1, [{ id: 'x', remainingAmount: 100 }]);
    expect(debtFingerprint(1, [{ id: 'x', remainingAmount: 100 }])).toBe(a);
    expect(debtFingerprint(1, [{ id: 'x', remainingAmount: 99 }])).not.toBe(a);
    expect(debtFingerprint(2, [{ id: 'x', remainingAmount: 100 }])).not.toBe(a);
    expect(
      debtFingerprint(1, [
        { id: 'x', remainingAmount: 100 },
        { id: 'y', remainingAmount: 1 },
      ]),
    ).not.toBe(a);
  });
});
