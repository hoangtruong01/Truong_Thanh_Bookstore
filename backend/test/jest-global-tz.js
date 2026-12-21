/**
 * DI-12-PER: chạy unit test theo UTC giống server production và GitHub Actions,
 * để lỗi "tính ngày theo giờ server" lộ ra cả trên máy dev đặt giờ Việt Nam.
 * globalSetup chạy trước khi tạo worker nên worker kế thừa TZ.
 */
module.exports = async () => {
  process.env.TZ = 'UTC';
};
