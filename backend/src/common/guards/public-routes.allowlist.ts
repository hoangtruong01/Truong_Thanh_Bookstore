/**
 * SEC-02: Danh sách route được phép truy cập không cần đăng nhập (không có AuthGuard('jwt'),
 * hoặc chỉ có OptionalJwtAuthGuard). Rà soát lần đầu 17/12/2026 từ hiện trạng code.
 *
 * Thêm mục mới chỉ khi route cố ý public và ghi rõ lý do/cơ chế bảo vệ thay thế.
 * Kiểm tra bởi public-route-allowlist.spec.ts. Xem danh sách hiện tại:
 *   SEC02_DUMP=1 npx jest src/common/guards/public-route-allowlist.spec.ts
 */
export interface PublicRouteAllowance {
  route: string; // "METHOD /path" không gồm tiền tố /api
  reason: string;
}

const AUTH =
  'Luồng đăng nhập/đăng ký/khôi phục mật khẩu; có throttler + khóa tài khoản';
const CATALOG = 'Danh mục công khai của storefront (chỉ đọc)';
const PRODUCT =
  'Sản phẩm công khai; OptionalJwt chỉ để áp giá theo nhóm khách nếu đã đăng nhập';
const BANNER =
  'Banner storefront và đếm hiển thị/nhấp (không chứa dữ liệu cá nhân)';
const MARKETING =
  'Tracking/A-B test/gợi ý cho khách chưa đăng nhập (dữ liệu ẩn danh)';
const GUEST_ORDER =
  'Đơn khách vãng lai: yêu cầu header x-guest-order-token riêng cho từng đơn';
const PAYMENT_CALLBACK =
  'Callback/IPN server-to-server của cổng thanh toán; xác thực chữ ký ở provider';

export const PUBLIC_ROUTE_ALLOWLIST: PublicRouteAllowance[] = [
  { route: 'GET /health', reason: 'Health check cho Render/uptime monitor' },

  { route: 'POST /auth/register', reason: AUTH },
  { route: 'POST /auth/login', reason: AUTH },
  {
    route: 'POST /auth/refresh',
    reason: 'Đổi refresh token (cookie httpOnly) lấy access token mới',
  },
  {
    route: 'POST /auth/logout',
    reason: 'Thu hồi refresh token hiện tại; không cần access token còn hạn',
  },
  { route: 'POST /auth/forgot-password', reason: AUTH },
  { route: 'POST /auth/verify-otp', reason: AUTH },
  { route: 'POST /auth/reset-password', reason: AUTH },

  { route: 'GET /banners/active', reason: BANNER },
  { route: 'GET /banners/active-popup', reason: BANNER },
  { route: 'POST /banners/:id/impression', reason: BANNER },
  { route: 'POST /banners/:id/click', reason: BANNER },

  { route: 'GET /categories', reason: CATALOG },
  { route: 'GET /categories/tree', reason: CATALOG },
  { route: 'GET /categories/parents', reason: CATALOG },
  { route: 'GET /categories/slug/:slug', reason: CATALOG },
  { route: 'GET /categories/:id', reason: CATALOG },
  { route: 'GET /categories/:id/subcategories', reason: CATALOG },

  { route: 'GET /products', reason: PRODUCT },
  { route: 'GET /products/featured', reason: PRODUCT },
  { route: 'GET /products/best-selling', reason: PRODUCT },
  { route: 'GET /products/discounted', reason: PRODUCT },
  { route: 'GET /products/new', reason: PRODUCT },
  { route: 'GET /products/search', reason: PRODUCT },
  { route: 'GET /products/suggestions', reason: PRODUCT },
  { route: 'GET /products/slug/:slug', reason: PRODUCT },
  { route: 'GET /products/:id/related', reason: PRODUCT },
  { route: 'GET /products/:id', reason: PRODUCT },
  { route: 'GET /products/:id/reviews', reason: 'Đánh giá đã duyệt (chỉ đọc)' },
  {
    route: 'POST /products/:id/alert',
    reason: 'Khách đăng ký báo khi có hàng (email), có throttler',
  },
  {
    route: 'GET /reviews/product/:productId',
    reason: 'Đánh giá đã duyệt (chỉ đọc)',
  },
  {
    route: 'GET /reviews/product/:productId/breakdown',
    reason: 'Thống kê sao đánh giá (chỉ đọc)',
  },

  {
    route: 'GET /promotions/active',
    reason: 'Khuyến mãi đang chạy hiển thị storefront',
  },
  {
    route: 'POST /promotions/apply',
    reason: 'Thử mã giảm giá; backend tính lại khi đặt đơn (OptionalJwt)',
  },

  {
    route: 'GET /landing-pages/public/:slug',
    reason: 'Landing page đã xuất bản (chỉ đọc)',
  },
  {
    route: 'POST /landing-pages/submit-order',
    reason: 'Đặt hàng từ landing page; giá do backend tính lại',
  },

  { route: 'GET /marketing/ab-testing/variant', reason: MARKETING },
  { route: 'POST /marketing/ab-testing/impression', reason: MARKETING },
  { route: 'POST /marketing/ab-testing/conversion', reason: MARKETING },
  { route: 'GET /marketing/livestreams/active', reason: MARKETING },
  { route: 'GET /marketing/recommendations/product/:id', reason: MARKETING },
  {
    route: 'GET /marketing/recommendations/personalized',
    reason:
      'Gợi ý chung khi chưa đăng nhập. Lưu ý: chưa có OptionalJwt nên hiện không cá nhân hóa cho khách đã đăng nhập',
  },
  { route: 'POST /marketing/events', reason: MARKETING },

  {
    route: 'POST /orders/checkout-preview',
    reason: 'Xem trước tổng tiền; backend tính lại khi tạo đơn (OptionalJwt)',
  },
  {
    route: 'GET /orders/pricing-policy',
    reason: 'Chính sách phí ship/giá công khai',
  },
  {
    route: 'POST /orders',
    reason: 'Đặt hàng cho cả khách vãng lai; giá/tồn do backend xác nhận',
  },
  { route: 'GET /orders/guest/:id', reason: GUEST_ORDER },
  { route: 'GET /orders/guest/:id/invoice', reason: GUEST_ORDER },
  { route: 'DELETE /orders/guest/:id', reason: GUEST_ORDER },

  {
    route: 'GET /payments/methods',
    reason: 'Danh sách phương thức thanh toán đang bật',
  },
  { route: 'POST /payments/callback', reason: PAYMENT_CALLBACK },
  { route: 'GET /payments/vnpay/ipn', reason: PAYMENT_CALLBACK },
  { route: 'POST /payments/momo/ipn', reason: PAYMENT_CALLBACK },

  {
    route: 'POST /sales-channels/webhooks/:provider',
    reason:
      'Webhook sàn TMĐT; bắt buộc chữ ký HMAC với SALES_CHANNEL_WEBHOOK_SECRET (fail-closed, SEC-02)',
  },

  { route: 'GET /seo/sitemap.xml', reason: 'Sitemap cho công cụ tìm kiếm' },
];
