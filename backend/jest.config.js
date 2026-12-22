/**
 * DI-12-PER: chạy unit test theo UTC giống server production và GitHub Actions,
 * để lỗi "tính ngày theo giờ server" lộ ra cả trên máy dev đặt giờ Việt Nam.
 * Đặt TZ ngay khi nạp config (tiến trình chính, trước khi tạo worker) nên đúng
 * với mọi cách gọi jest, kể cả `--rootDir .` trong CI.
 */
process.env.TZ = 'UTC';

module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },
  collectCoverageFrom: ['**/*.(t|j)s'],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
};
