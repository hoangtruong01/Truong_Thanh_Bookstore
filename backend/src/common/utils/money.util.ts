/**
 * DI-12-RND — quy tắc làm tròn tiền VND dùng chung.
 *
 * VND không có đơn vị lẻ: mọi số tiền được LƯU hoặc THU/CHI phải là số nguyên đồng.
 * Làm tròn nửa xa số 0 (2.5 → 3, -2.5 → -3) để kết quả đối xứng cho khoản âm/dương.
 *
 * Chỉ dùng cho số tiền cuối (đơn giá áp dụng, giá trị dòng, chiết khấu, tổng tiền).
 * KHÔNG dùng cho giá trị trung gian dùng để phân bổ (vd. `netUnitPrice`), vì làm tròn
 * sớm sẽ khiến tổng hoàn trả lệch khỏi số đã thu.
 *
 * Giá trị không hữu hạn (NaN/Infinity) được trả nguyên để lớp kiểm tra phía sau báo lỗi,
 * không bị che thành 0.
 */
export function roundVnd(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  return rounded === 0 ? 0 : rounded; // chuẩn hoá -0
}
