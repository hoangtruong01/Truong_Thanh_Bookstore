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
  // Production dùng htmlparser2 ≥12 (ESM-only, bản vá domutils GHSA-42h4-gpjh-8xhf…; Node ≥22.12 require() được ESM).
  // Jest chạy với --experimental-vm-modules không nạp được gói ESM đó qua require() của sanitize-html,
  // nên chỉ trong test trỏ sang bản CommonJS 10.1.0 (devDependency, không đóng gói lên production).
  moduleNameMapper: {
    '^htmlparser2$': require('path').join(__dirname, 'node_modules/htmlparser2-cjs-for-jest'),
  },
  collectCoverageFrom: ['**/*.(t|j)s'],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
};
