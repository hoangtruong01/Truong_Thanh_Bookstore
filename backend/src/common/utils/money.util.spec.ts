import { roundVnd } from './money.util';

describe('roundVnd (DI-12-RND)', () => {
  it.each([
    [1000, 1000],
    [1000.4, 1000],
    [1000.5, 1001],
    [2.5, 3],
    [-2.5, -3],
    [-1000.4, -1000],
    [-0.4, 0],
    [0, 0],
  ])('roundVnd(%p) = %p', (input, expected) => {
    expect(roundVnd(input)).toBe(expected);
  });

  it('chuẩn hoá -0 thành 0', () => {
    expect(Object.is(roundVnd(-0.2), 0)).toBe(true);
  });

  it('không che giá trị không hợp lệ thành 0', () => {
    expect(roundVnd(NaN)).toBeNaN();
    expect(roundVnd(Infinity)).toBe(Infinity);
  });
});
