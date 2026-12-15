import { checkGrounding, extractNumbers, parseVnNumber } from './grounding';

describe('grounding', () => {
  it('parses Vietnamese and international number formats', () => {
    expect(parseVnNumber('1.234.567')).toBe(1234567);
    expect(parseVnNumber('1,234,567')).toBe(1234567);
    expect(parseVnNumber('12,5')).toBe(12.5);
    expect(parseVnNumber('1.234.567,5')).toBe(1234567.5);
  });

  it('extracts money-sized numbers with units and ignores years / small numbers', () => {
    const found = extractNumbers(
      'Năm 2026, doanh thu 12,5 triệu đ (1.234.567 đ), 15 đơn, biên 23,4%',
    ).map((n) => n.value);
    expect(found).toEqual([12_500_000, 1_234_567]);
  });

  it('accepts numbers present in tool data and rounded unit forms', () => {
    const report = checkGrounding(
      'Doanh thu 12.480.000 đ, khoảng 12,5 triệu.',
      [{ totals: { total: 12_480_000 } }],
    );
    expect(report.unverified).toEqual([]);
    expect(report.checked).toBe(2);
  });

  it('flags numbers that do not appear in any tool result (hallucination signal)', () => {
    const report = checkGrounding('Lợi nhuận đạt 9.999.999 đ', [
      { totals: { grossProfit: 1_000_000 } },
    ]);
    expect(report.unverified).toEqual(['9.999.999']);
  });
});
