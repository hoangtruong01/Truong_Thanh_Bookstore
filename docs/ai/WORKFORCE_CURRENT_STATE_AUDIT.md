# Workforce — audit nền tảng, 2026-12-16

Baseline: `main` tại `80c65a9`, đã fetch origin và fast-forward từ `6d25d87`.
Thay đổi có sẵn trong `data-exchange.service.ts` và `.claude/` được giữ nguyên.
Đây là audit source cho nhóm nền tảng đầu tiên, không phải nghiệm thu toàn bộ ERP.

## Hiện trạng đã kiểm tra

| Phân hệ | Bằng chứng trong source | Kết luận / việc tiếp theo |
|---|---|---|
| Users / Auth | `users/schemas/user.schema.ts`, `common/guards/permissions.guard.ts` | User có role, trạng thái, permissions; chưa có Employee/Compensation. Guard dùng **OR** giữa các permission; ADMIN/SUPER_ADMIN bypass. Quyền lương phải tách khỏi quyền User và bổ sung kiểm tra resource. |
| POS / attribution | `pos/schemas/pos-order.schema.ts`, `pos.service.ts` (`createPOSOrder`) | Có `cashier`, `cashierName`, `customerType`, `items.costPrice`, `baseQuantity`, `paymentMovements`, `refundHistory`; chưa có salesperson hoặc tỷ lệ chia doanh số. Không thể coi cashier là salesperson. |
| Online orders | `orders/schemas/order.schema.ts`, `reports/revenue/revenue-metrics.service.ts` | Có giá vốn dòng hàng và refund history; chưa có attribution. Đơn tự phát sinh và lịch sử phải để UNALLOCATED. |
| Chốt ca | `pos.controller.ts`, `pos.service.ts` (`getShiftClosingById`, `getSessionReport`) | Danh sách/báo cáo giới hạn cashier; chi tiết trước bản vá không kiểm ownership. Đã sửa query theo actor. DI-08 đã sửa 17/12/2026 (TESTED unit): session trả `cashRefunded/transferRefunded/debtReliefRefunded` và doanh số gộp; lần hoàn mới phân loại theo sổ quỹ đã chi thật. Biên bản/bản ghi hoàn trước ngày này vẫn theo cách tính cũ. |
| CRM / B2B | `customers/schemas/customer-crm-profile.schema.ts` | Có retail/wholesale, tier, thống kê chi tiêu, công nợ, lịch sử đổi tier. Chưa tìm thấy customer assignment, territory, visit, pipeline trong các module đã kiểm tra. |
| Pricing | `pricing/schemas/price-policy.schema.ts` | Có scope kênh/tier/sản phẩm, bậc số lượng, ngày hiệu lực, sàn lãi và stacking. Tái sử dụng, không tạo engine giá sỉ mới. Chưa có scope customer ID riêng trong schema này. |
| Credit / Receivables | `finance/schemas/customer-credit-profile.schema.ts`, `finance.service.ts` | Có hạn mức, paymentTermDays, duyệt và audit; thu công nợ dùng WHOLESALE_COLLECTION. `reverseEntry` đã khôi phục receivable/payable từ 17/12/2026 (DI-11, TESTED unit); chưa kiểm trên replica set và chưa đối soát các phiếu đã đảo trước đó (DI-11-DATA). Chưa dùng làm căn cứ hoa hồng đã thu cho đến khi hai việc này xong. |
| Revenue / COGS | `reports/revenue/revenue-metrics.ts`, `.service.ts` | DI-01 có nguồn chung, hoàn theo ngày, đơn vị cơ bản POS, hàng GOOD giảm giá vốn. Giá vốn thiếu có thể thành 0; chưa đủ điều kiện để trả thưởng dựa trên lợi nhuận. DI-01b/DI-02 còn phải xử lý. |
| Finance | `finance/schemas/cash-entry.schema.ts`, `finance.service.ts` | Có SALARY_EXPENSE nhưng không có payroll accrual/workflow. Phiếu đảo giữ category và đảo direction. Không được dùng phiếu chi làm cả chi phí phải trả và tiền đã trả. |
| AI | `ai/tools/business-tool.registry.ts`, `business-tool.interface.ts`, `report-tools.ts` | Registry read-only, quyền cùng OR convention; kết quả có source/period/definitions/limitations. Chưa có Workforce tools. AiActor có id nhưng workforce service vẫn phải kiểm tra phạm vi riêng. |
| Admin / Mobile | `frontend/src/router/index.ts`, `mobile/lib/main.dart`, cây screens/providers | Admin có nghiệp vụ hiện hữu; chưa có trung tâm HRM. Flutter dùng shared ApiClient và các provider thương mại; chưa tìm thấy không gian nhân viên. Cần mockup duyệt trước UI mới. |

## Bản vá nhóm đầu tiên

- **DI-07:** `getFinancialReconciliation` dùng RevenueMetricsService thay logic doanh thu riêng; cash basis chỉ từ POS_REVENUE, ONLINE_REVENUE, WHOLESALE_COLLECTION và REFUND đã ghi sổ. Loại chi lương, trả NCC, góp vốn, DRAFT, CANCELLED, deleted. Lấy `postedAt`, không trộn `createdAt`. Giữ phiếu gốc REVERSED và phiếu đảo đúng ngày, đúng dấu. Không suy đoán tiền thu/chi từ tổng đơn hay hoàn công nợ.
- API giữ các trường cũ, bổ sung `cashBasisSource`, `revenueIncludesShipping`, `limitations`. `isBalanced` chỉ có nghĩa tổng chênh lệch bằng 0, không chứng minh đầy đủ chứng từ. Phí ship không vào doanh thu vẫn có thể nằm trong dòng tiền.
- **WF-SEC-01:** chi tiết chốt ca dùng actor JWT; STAFF chỉ xem ca của mình, ADMIN/SUPER_ADMIN theo quyền quản trị hiện hữu. Ca ngoài phạm vi trả 404 trước populate dữ liệu.
- Không migration, không ghi DB, không thay chính sách lương, không thêm dependency. Rollback bằng hoàn nguyên riêng diff của bản vá; giữ thay đổi data-exchange có sẵn.

## Giới hạn / nghiệm thu

Unit/regression và typecheck đã chạy; số liệu/lệnh cuối cùng ở `AI_PROGRESS_TRACKER.md`.
Docker daemon local không hoạt động, `mongod` không có trong PATH: integration Mongo replica set **BLOCKED**. Không dùng DB production để test.
Chưa kiểm chứng HTTP/JWT E2E, Admin bằng trình duyệt, Flutter hoặc provider AI thật trong nhóm này.
Sau audit đã bổ sung `workforce/` với Employee cơ bản, self profile, attribution nháp/duyệt và audit transactional; xem API và giới hạn ở `WORKFORCE_ARCHITECTURE.md`. Chưa có hợp đồng/compensation/chấm công, KPI/commission/payroll/B2B/mobile/AI Workforce. Source audit trong bảng là baseline trước bổ sung này.
