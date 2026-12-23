import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { resetSeoForRoute } from '@/composables/useSeoMeta';

// Layouts - lazy loaded so storefront visitors never download the admin shell (and vice versa).
// Guards below only read route meta/name, never the component objects.
const CustomerLayout = () => import('@/layouts/CustomerLayout.vue');
const AdminLayout = () => import('@/layouts/AdminLayout.vue');
const AuthLayout = () => import('@/layouts/AuthLayout.vue');

// Customer Pages - lazy loaded for better performance (PERF-01)
const Home = () => import('@/pages/customer/Home.vue');
const ProductList = () => import('@/pages/customer/ProductList.vue');
const ProductDetail = () => import('@/pages/customer/ProductDetail.vue');
const Cart = () => import('@/pages/customer/Cart.vue');
const Checkout = () => import('@/pages/customer/Checkout.vue');
const Login = () => import('@/pages/customer/Login.vue');
const Register = () => import('@/pages/customer/Register.vue');
const ForgotPassword = () => import('@/pages/customer/ForgotPassword.vue');
const LandingPageDetail = () => import('@/pages/customer/LandingPageDetail.vue');
const DealHot = () => import('@/pages/customer/DealHot.vue');
const MyOrders = () => import('@/pages/customer/MyOrders.vue');
const Info = () => import('@/pages/customer/Info.vue');
const OrderDetail = () => import('@/pages/customer/OrderDetail.vue');
const Addresses = () => import('@/pages/customer/Addresses.vue');
const Wishlist = () => import('@/pages/customer/Wishlist.vue');

// Admin Pages - lazy loaded
const AdminDashboard = () => import('@/pages/admin/Dashboard.vue');
const AdminProducts = () => import('@/pages/admin/Products.vue');
const AdminProductForm = () => import('@/pages/admin/ProductForm.vue');
const AdminOrders = () => import('@/pages/admin/Orders.vue');
const AdminInventory = () => import('@/pages/admin/Inventory.vue');
const AdminSuppliers = () => import('@/pages/admin/Suppliers.vue');
const AdminPurchases = () => import('@/pages/admin/Purchases.vue');
const AdminStockAudits = () => import('@/pages/admin/StockAudits.vue');
const AdminPricing = () => import('@/pages/admin/PricingPolicies.vue');
const AdminCashbook = () => import('@/pages/admin/Cashbook.vue');
const AdminPOS = () => import('@/pages/admin/POS.vue');
const AdminCustomers = () => import('@/pages/admin/Customers.vue');
const AdminPromotions = () => import('@/pages/admin/Promotions.vue');
const AdminReports = () => import('@/pages/admin/Reports.vue');
const AdminCombos = () => import('@/pages/admin/Combos.vue');
const AdminLandingPages = () => import('@/pages/admin/LandingPages.vue');
const AdminBanners = () => import('@/pages/admin/Banners.vue');
const AdminMarketingCampaigns = () => import('@/pages/admin/MarketingCampaigns.vue');
const AdminSocialPosts = () => import('@/pages/admin/SocialPosts.vue');
const AdminOptimization = () => import('@/pages/admin/OptimizationCenter.vue');
const AdminSalesChannels = () => import('@/pages/admin/SalesChannels.vue');
const AdminReviews = () => import('@/pages/admin/Reviews.vue');
const AdminWarehouses = () => import('@/pages/admin/Warehouses.vue');
const AdminDocuments = () => import('@/pages/admin/Documents.vue');
const AdminQuotations = () => import('@/pages/admin/SupplierQuotations.vue');
const AdminUsers = () => import('@/pages/admin/Users.vue');
const AdminAuditLogs = () => import('@/pages/admin/AuditLogs.vue');
const AdminDebtReminderTemplate = () => import('@/pages/admin/DebtReminderTemplate.vue');
// Bố cục theo vai trò (mockup docs/mockups/role-based-layouts.html, duyệt 23/12/2026)
const AdminMyWork = () => import('@/pages/admin/MyWork.vue');
const AdminMyAttendance = () => import('@/pages/admin/workforce/MyAttendance.vue');
const AdminMyRequests = () => import('@/pages/admin/workforce/MyRequests.vue');
const AdminWorkforceAttendance = () => import('@/pages/admin/workforce/AttendanceManage.vue');
const AdminWorkforceRequests = () => import('@/pages/admin/workforce/RequestsManage.vue');
const AdminWorkforceEmployees = () => import('@/pages/admin/workforce/EmployeesManage.vue');

// 404 Page (UX-04)
const NotFound = () => import('@/pages/NotFound.vue');

const routes = [
  {
    path: '/',
    component: CustomerLayout,
    children: [
      { path: '', name: 'Home', component: Home },
      { path: 'products', name: 'ProductList', component: ProductList },
      { path: 'products/:id', name: 'ProductDetail', component: ProductDetail },
      { path: 'cart', name: 'Cart', component: Cart, meta: { noIndex: true } },
      { path: 'checkout', name: 'Checkout', component: Checkout, meta: { noIndex: true } },
      { path: 'deal-hot', name: 'DealHot', component: DealHot },
      { path: 't/:slug', name: 'LandingPageDetail', component: LandingPageDetail },
      { path: 'info', name: 'Info', component: Info },
      { path: 'my-orders', name: 'MyOrders', component: MyOrders, meta: { requiresAuth: true, noIndex: true } },
      { path: 'my-orders/:id', name: 'OrderDetail', component: OrderDetail, meta: { requiresAuth: true, noIndex: true } },
      { path: 'guest-orders/:id', name: 'GuestOrderDetail', component: OrderDetail, meta: { noIndex: true } },
      { path: 'addresses', name: 'Addresses', component: Addresses, meta: { requiresAuth: true, noIndex: true } },
      { path: 'wishlist', name: 'Wishlist', component: Wishlist, meta: { requiresAuth: true, noIndex: true } },
    ],
  },
  {
    path: '/',
    component: AuthLayout,
    children: [
      { path: 'login', name: 'Login', component: Login, meta: { guestOnly: true, noIndex: true } },
      { path: 'register', name: 'Register', component: Register, meta: { guestOnly: true, noIndex: true } },
      { path: 'forgot-password', name: 'ForgotPassword', component: ForgotPassword, meta: { guestOnly: true, noIndex: true } },
    ],
  },
  {
    path: '/admin',
    component: AdminLayout,
    meta: { requiresAdmin: true, noIndex: true },
    children: [
      { path: '', redirect: { name: 'AdminDashboard' } },
      { path: 'dashboard', name: 'AdminDashboard', component: AdminDashboard },
      { path: 'products', name: 'AdminProducts', component: AdminProducts, meta: { permission: 'MANAGE_PRODUCTS' } },
      { path: 'products/create', name: 'AdminProductCreate', component: AdminProductForm, meta: { permission: 'MANAGE_PRODUCTS' } },
      { path: 'products/:id/edit', name: 'AdminProductEdit', component: AdminProductForm, meta: { permission: 'MANAGE_PRODUCTS' } },
      { path: 'orders', name: 'AdminOrders', component: AdminOrders, meta: { permission: 'MANAGE_ORDERS' } },
      { path: 'pos', name: 'AdminPOS', component: AdminPOS, meta: { permission: 'POS_ACCESS' } },
      { path: 'inventory', name: 'AdminInventory', component: AdminInventory, meta: { permission: 'MANAGE_INVENTORY' } },
      { path: 'warehouses', name: 'AdminWarehouses', component: AdminWarehouses, meta: { permission: 'MANAGE_INVENTORY' } },
      { path: 'suppliers', name: 'AdminSuppliers', component: AdminSuppliers, meta: { permission: 'MANAGE_INVENTORY' } },
      { path: 'purchases', name: 'AdminPurchases', component: AdminPurchases, meta: { permission: 'MANAGE_INVENTORY' } },
      { path: 'quotations', name: 'AdminQuotations', component: AdminQuotations, meta: { permission: 'MANAGE_INVENTORY' } },
      { path: 'stock-audits', name: 'AdminStockAudits', component: AdminStockAudits, meta: { permission: 'MANAGE_INVENTORY' } },
      { path: 'pricing', name: 'AdminPricing', component: AdminPricing, meta: { permission: 'MANAGE_PRICING' } },
      { path: 'cashbook', name: 'AdminCashbook', component: AdminCashbook, meta: { permission: 'MANAGE_FINANCE' } },
      { path: 'documents', name: 'AdminDocuments', component: AdminDocuments, meta: { permission: 'MANAGE_FINANCE' } },
      { path: 'combos', name: 'AdminCombos', component: AdminCombos, meta: { permission: 'MANAGE_PRODUCTS' } },
      { path: 'reviews', name: 'AdminReviews', component: AdminReviews, meta: { permission: 'MANAGE_PRODUCTS' } },
      { path: 'customers', name: 'AdminCustomers', component: AdminCustomers, meta: { permission: 'MANAGE_CUSTOMERS' } },
      { path: 'promotions', name: 'AdminPromotions', component: AdminPromotions, meta: { permission: 'MANAGE_PROMOTIONS' } },
      { path: 'reports', name: 'AdminReports', component: AdminReports, meta: { permission: 'VIEW_REPORTS' } },
      { path: 'landing-pages', name: 'AdminLandingPages', component: AdminLandingPages, meta: { permission: 'MANAGE_LANDING_PAGES' } },
      { path: 'banners', name: 'AdminBanners', component: AdminBanners, meta: { permission: 'MANAGE_BANNERS' } },
      { path: 'marketing/campaigns', name: 'AdminCampaigns', component: AdminMarketingCampaigns, meta: { permission: 'MANAGE_BANNERS' } },
      { path: 'marketing/social', name: 'AdminSocialPosts', component: AdminSocialPosts, meta: { permission: 'MANAGE_BANNERS' } },
      { path: 'marketing/optimization', name: 'AdminOptimization', component: AdminOptimization, meta: { permission: 'MANAGE_BANNERS' } },
      { path: 'sales-channels', name: 'AdminSalesChannels', component: AdminSalesChannels, meta: { permission: 'MANAGE_BANNERS' } },
      // Xem: MANAGE_FINANCE; sửa/xem thử mẫu: chỉ ADMIN/SUPER_ADMIN (trang tự khóa ở chế độ chỉ đọc).
      { path: 'settings/debt-reminder-template', name: 'AdminDebtReminderTemplate', component: AdminDebtReminderTemplate, meta: { permission: 'MANAGE_FINANCE' } },
      { path: 'users', name: 'AdminUsers', component: AdminUsers, meta: { requiresSuperAdminOrAdmin: true } },
      { path: 'audit-logs', name: 'AdminAuditLogs', component: AdminAuditLogs, meta: { requiresSuperAdminOrAdmin: true } },
      // Nhân viên: trang đầu + tự phục vụ (API /workforce/*/me, STAFF trở lên)
      { path: 'my-work', name: 'AdminMyWork', component: AdminMyWork },
      { path: 'workforce/my-attendance', name: 'AdminMyAttendance', component: AdminMyAttendance },
      { path: 'workforce/my-requests', name: 'AdminMyRequests', component: AdminMyRequests },
      // Quản lý nhân sự: API chỉ ADMIN/SUPER_ADMIN
      { path: 'workforce/attendance', name: 'AdminWorkforceAttendance', component: AdminWorkforceAttendance, meta: { requiresSuperAdminOrAdmin: true } },
      { path: 'workforce/requests', name: 'AdminWorkforceRequests', component: AdminWorkforceRequests, meta: { requiresSuperAdminOrAdmin: true } },
      { path: 'workforce/employees', name: 'AdminWorkforceEmployees', component: AdminWorkforceEmployees, meta: { requiresSuperAdminOrAdmin: true } },
    ],
  },
  // UX-04: Proper 404 page instead of silent redirect
  // SEO-TASK-007: trang 404 không được index (SPA trả HTTP 200 => tránh soft-404 bị index)
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: NotFound, meta: { noIndex: true } },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) {
      return savedPosition;
    }
    if (to.path === from.path) {
      return {};
    }
    return { top: 0 };
  },
});

router.beforeEach(async (to, _from, next) => {
  const authStore = useAuthStore();

  // FE-01: Controlled Auth Hydration - Guarantee session validity before evaluating access
  if (!authStore.isHydrated) {
    await authStore.hydrateAuth();
  }

  if (to.matched.some((record) => record.meta.requiresAuth) && !authStore.isAuthenticated) {
    next({ name: 'Login', query: { redirect: to.fullPath } });
  } else if (to.matched.some((record) => record.meta.requiresAdmin)) {
    if (!authStore.isStaff) {
      next({ name: 'Login', query: { redirect: to.fullPath } });
    } else {
      const user = authStore.user;
      // Nhân viên mở "Tổng quan" (kể cả sau đăng nhập) → trang "Việc của tôi".
      if (to.name === 'AdminDashboard' && user && user.role === 'STAFF') {
        next({ name: 'AdminMyWork' });
        return;
      }
      if (to.matched.some((record) => record.meta.requiresSuperAdminOrAdmin)) {
        if (!authStore.isAdmin) {
          next({ name: 'AdminDashboard' });
          return;
        }
      }
      if (user && user.role === 'STAFF') {
        const requiredPermission = to.meta.permission as string | undefined;
        if (requiredPermission && !(user.permissions || []).includes(requiredPermission)) {
          next({ name: 'AdminDashboard' });
          return;
        }
      }
      next();
    }
  } else if (to.meta.guestOnly && authStore.isAuthenticated) {
    next({ name: 'Home' });
  } else {
    next();
  }
});

// FIX-3.1 + SEO-TASK-003: reset head SEO (title, robots, canonical, og, description) khi đổi route.
// Điều hướng chỉ đổi query/param trên CÙNG route (vd. lọc danh mục, sang sản phẩm khác) do
// useSeoMeta của chính component xử lý => không ghi đè ở đây (tránh title/robots bị "nhảy").
router.afterEach((to, from) => {
  if (from.name && to.name === from.name) return;

  const noIndex = to.matched.some((record) => record.meta.noIndex);

  const titles: Record<string, string> = {
    Home: 'Trường Thành Stationery — Dụng Cụ Học Tập & Văn Phòng Phẩm Chính Hãng',
    ProductList: 'Danh Sách Sản Phẩm — Trường Thành Stationery',
    ProductDetail: 'Chi Tiết Sản Phẩm — Trường Thành Stationery',
    Cart: 'Giỏ Hàng — Trường Thành Stationery',
    Checkout: 'Thanh Toán — Trường Thành Stationery',
    Login: 'Đăng Nhập — Trường Thành Stationery',
    Register: 'Đăng Ký Tài Khoản — Trường Thành Stationery',
    ForgotPassword: 'Quên Mật Khẩu — Trường Thành Stationery',
    MyOrders: 'Đơn Hàng Của Tôi — Trường Thành Stationery',
    OrderDetail: 'Chi Tiết Đơn Hàng — Trường Thành Stationery',
    Addresses: 'Sổ Địa Chỉ — Trường Thành Stationery',
    Wishlist: 'Danh Sách Yêu Thích — Trường Thành Stationery',
    AdminDashboard: 'Tổng Quan Báo Cáo — Trường Thành Admin',
    AdminProducts: 'Quản Lý Sản Phẩm — Trường Thành Admin',
    AdminOrders: 'Quản Lý Đơn Hàng — Trường Thành Admin',
    AdminInventory: 'Quản Lý Tồn Kho — Trường Thành Admin',
    AdminSuppliers: 'Quản Lý Nhà Cung Cấp — Trường Thành Admin',
    AdminPurchases: 'Mua Hàng & Nhập Kho — Trường Thành Admin',
    AdminStockAudits: 'Kiểm Kê Kho — Trường Thành Admin',
    AdminPricing: 'Chính Sách Giá & Biên Lợi Nhuận — Trường Thành Admin',
    AdminCashbook: 'Sổ Quỹ & Thu Chi — Trường Thành Admin',
    AdminReviews: 'Kiểm Duyệt Đánh Giá — Trường Thành Admin',
    AdminCustomers: 'Quản Lý Khách Hàng — Trường Thành Admin',
    AdminPromotions: 'Mã Khuyến Mãi — Trường Thành Admin',
    AdminReports: 'Báo Cáo Doanh Thu — Trường Thành Admin',
    // BUG-024: admin pages that previously fell back to the storefront title
    AdminProductCreate: 'Thêm Sản Phẩm — Trường Thành Admin',
    AdminProductEdit: 'Sửa Sản Phẩm — Trường Thành Admin',
    AdminPOS: 'Bán Hàng Tại Quầy (POS) — Trường Thành Admin',
    AdminWarehouses: 'Kho & Điều Chuyển — Trường Thành Admin',
    AdminQuotations: 'Báo Giá Nhà Cung Cấp — Trường Thành Admin',
    AdminDocuments: 'Chứng Từ — Trường Thành Admin',
    AdminCombos: 'Quản Lý Combo — Trường Thành Admin',
    AdminLandingPages: 'Landing Page — Trường Thành Admin',
    AdminBanners: 'Banner & Popup — Trường Thành Admin',
    AdminCampaigns: 'Chiến Dịch Marketing — Trường Thành Admin',
    AdminSocialPosts: 'Mạng Xã Hội & Đo Lường Quảng Cáo — Trường Thành Admin',
    AdminOptimization: 'Tối Ưu Hóa & Tăng Trưởng (R4) — Trường Thành Admin',
    AdminSalesChannels: 'Kênh Bán Hàng & TikTok Shop — Trường Thành Admin',
    AdminUsers: 'Quản Lý Nhân Viên & Phân Quyền — Trường Thành Admin',
    AdminAuditLogs: 'Nhật Ký Thao Tác — Trường Thành Admin',
    AdminDebtReminderTemplate: 'Mẫu Thông Báo Nhắc Nợ — Trường Thành Admin',
    AdminMyWork: 'Việc Của Tôi — Trường Thành Admin',
    AdminMyAttendance: 'Chấm Công Của Tôi — Trường Thành Admin',
    AdminMyRequests: 'Nghỉ Phép & Tăng Ca Của Tôi — Trường Thành Admin',
    AdminWorkforceAttendance: 'Chấm Công & Ca — Trường Thành Admin',
    AdminWorkforceRequests: 'Nghỉ Phép & Tăng Ca — Trường Thành Admin',
    AdminWorkforceEmployees: 'Hồ Sơ Nhân Viên — Trường Thành Admin',
    DealHot: 'Deal Sốc Giờ Vàng — Trường Thành Stationery',
    Info: 'Thông Tin & Chính Sách — Trường Thành Stationery',
    LandingPageDetail: 'Trường Thành Stationery',
    GuestOrderDetail: 'Tra Cứu Đơn Hàng — Trường Thành Stationery',
    NotFound: '404 - Không Tìm Thấy Trang — Trường Thành Stationery',
  };
  const pageTitle = titles[to.name as string] || 'Trường Thành Stationery';
  resetSeoForRoute(pageTitle, noIndex);
  document.title = pageTitle;
});

export default router;
