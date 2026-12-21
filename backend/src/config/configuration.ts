/**
 * DI-04: mặc định CHẾ ĐỘ MỘT KHO (fail-safe). Chỉ tắt khi đặt rõ `false`/`0`.
 * Lý do: mọi luồng bán/nhập/trả/kiểm kê chỉ cập nhật tồn tổng, không cập nhật
 * WarehouseStock; bật đa kho khi chưa xong DI-04 làm tồn theo kho sai. Trước đây
 * thiếu biến môi trường = đa kho.
 */
export function parseSingleWarehouseMode(raw: string | undefined): boolean {
  const value = (raw ?? '').trim().toLowerCase();
  return !(value === 'false' || value === '0');
}

export default () => ({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  database: {
    uri: process.env.MONGODB_URI || process.env.MONGO_URI,
  },
  jwt: {
    secret: process.env.JWT_SECRET,
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    resetSecret: process.env.JWT_RESET_SECRET,
    expiresIn:
      process.env.JWT_EXPIRES_IN || process.env.JWT_EXPIRATION || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  },
  cors: {
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  },
  singleWarehouseMode: parseSingleWarehouseMode(
    process.env.SINGLE_WAREHOUSE_MODE,
  ),
  authLockout: {
    maxAttempts: parseInt(process.env.AUTH_LOCKOUT_MAX_ATTEMPTS || '10', 10),
    durationSeconds: parseInt(
      process.env.AUTH_LOCKOUT_DURATION_SECONDS || '900',
      10,
    ),
    windowSeconds: parseInt(
      process.env.AUTH_LOCKOUT_WINDOW_SECONDS || '900',
      10,
    ),
  },
  cookie: {
    sameSite: process.env.COOKIE_SAME_SITE || 'lax',
    secure:
      process.env.COOKIE_SECURE === 'true' ||
      process.env.NODE_ENV === 'production',
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY,
  },
  googleSheet: {
    webAppUrl: process.env.GOOGLE_SHEET_WEBAPP_URL,
  },
  email: {
    host: process.env.EMAIL_HOST,
    port: parseInt(process.env.EMAIL_PORT || '587', 10),
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
    from:
      process.env.EMAIL_FROM ||
      '"Trường Thành Bookstore" <no-reply@truongthanh.vn>',
  },
});
