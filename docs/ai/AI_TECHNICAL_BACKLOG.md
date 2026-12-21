# AI_TECHNICAL_BACKLOG — Trường Thành AI-Powered Retail ERP

> Backlog đã xác minh với code (xem `AI_CURRENT_STATE_AUDIT.md`). Cập nhật: 2026-12-15.
> Trạng thái: NOT STARTED · DESIGNED · IN PROGRESS · IMPLEMENTED · TESTED · VERIFIED · BLOCKED · DEFERRED.
> **IMPLEMENTED/TESTED ≠ VERIFIED.** VERIFIED nghĩa là đã kiểm trên môi trường thật (DB thật, provider thật, người dùng nghiệm thu).
> 🔑 = cần chủ cửa hàng hoặc chủ dự án quyết định trước khi làm.

## P0 — Nền tảng bắt buộc

| ID | Việc | Trạng thái | Dependency | Tiêu chí nghiệm thu | Test cần có |
|---|---|---|---|---|---|
| AUDIT-00 | Audit Phase 00 + baseline | TESTED | — | Tài liệu audit + baseline ghi số test thật | — |
| AI-01 | Landing Page AI đi qua Gateway, bỏ model đã tắt | TESTED | AI-GW-01 | Gọi được model cấu hình; usage log có bản ghi `landing-page.generate` | Đã có unit. **Cần:** chạy thật với key hợp lệ (VERIFIED) |
| MKT-AI-01 | Không bịa đánh giá, giá gốc, % giảm trên landing page | TESTED | — | Không có testimonials/originalPrice do hệ thống tự tạo | Đã có backend + frontend |
| MKT-AI-02 | Đồng hồ khan hiếm tự đặt lại và badge mặc định "GIẢM GIÁ DUY NHẤT HÔM NAY" | CLOSED (giữ nguyên) | — | Chủ cửa hàng quyết định 15/12/2026: **giữ** đồng hồ đếm ngược | — |
| AI-GW-01 | AI Gateway: provider abstraction, kill switch, hạn mức, usage log | TESTED | — | Như `AI_ARCHITECTURE.md` §4 | Đã có. **Cần:** e2e với Mongo thật cho truy vấn hạn mức |
| AI-COP-01 | Copilot read-only + 6 công cụ báo cáo + grounding | TESTED | AI-GW-01 | Câu trả lời có `sources` (kỳ, định nghĩa, giới hạn); STAFF không thấy công cụ ngoài quyền | Đã có unit. **Cần:** bộ eval câu hỏi chuẩn (AI-EVAL-01) |
| AI-UI-01 | Màn Trợ lý AI trong Admin (khung hỏi đáp + bảng nguồn + cảnh báo số chưa đối chiếu) | NOT STARTED | AI-COP-01; **duyệt mockup trước** (AGENTS.md) | Hiện nguồn, kỳ, giới hạn cạnh câu trả lời; xử lý 429/503 thân thiện; dùng được chế độ "chạy công cụ" khi chưa có key | Vitest contract cho service + page |
| DI-03 | Ledger reference POS duy nhất (bán đa đơn vị, hoàn nhiều đợt) | TESTED | — | Bán "1 hộp + 3 cây" và hoàn 2 đợt không lỗi E11000 | Đã có unit. **Cần:** chạy integration trên replica set CI |
| DI-01 | Chuẩn hóa định nghĩa doanh thu dùng chung | TESTED (backend, unit) | Đã chốt Q1 | Dashboard, báo cáo doanh thu, summary và AI dùng `RevenueMetricsService`; phí ship theo cấu hình admin (`GET/PATCH /reports/settings`, PATCH chỉ ADMIN); hoàn tiền trừ vào ngày hoàn; giá vốn trừ hàng trả nhập lại kho | Đã có fixture: ship, giảm giá, hoàn một phần, hoàn khác ngày/khác tháng, hủy sau thanh toán, POS đa đơn vị, hàng trả hỏng. **Còn:** UI bật/tắt trong Reports (DI-01-UI, chờ duyệt mockup); integration với Mongo thật; tăng trưởng và doanh thu theo danh mục đã theo định nghĩa mới (DI-01b, 17/12) |
| DI-01-UI | Công tắc "Doanh thu gồm phí ship" + cột Phí ship/Hoàn tiền trong màn Báo cáo | TESTED (Vitest) | Mockup đã duyệt 15/12/2026 | `RevenueDefinitionCard.vue` (công tắc ADMIN, nhãn chỉ đọc cho STAFF, xác nhận trước khi đổi, lịch sử); Reports.vue thêm cột Phí ship, dòng tổng, dải phân tích, trạng thái tải/trống | 12 test Vitest. **Còn:** xem thử trên trình duyệt với dữ liệu thật |
| DI-01b | Đưa tỷ lệ tăng trưởng doanh thu và doanh thu theo danh mục về cùng định nghĩa DI-01 | TESTED (backend, unit) 17/12 | DI-01 | Tăng trưởng tính từ `RevenueMetricsService` (`ReportsService.getGrowth`, Online + POS + Sỉ, so cùng kỳ theo giờ VN); danh mục công bố cách phân bổ (`revenue/category-revenue.ts`, `definitions/limitations` của công cụ AI) | Unit: phân bổ làm tròn, online trừ ship, hoàn theo ngày hoàn, POS theo dòng, POS cũ, danh mục "Khác", đối chiếu tổng danh mục = DI-01 không ship; kỳ so sánh VN; mutation check. **Còn:** integration Mongo thật; summary không truyền ngày vẫn quét toàn bộ lịch sử (hiệu năng) |
| DI-02b | Lợi nhuận theo sản phẩm theo DI-01; tách giá vốn thực tế / ước tính / thiếu | TESTED (unit, 2026-12-21) | DI-01, DI-01b | `revenue/product-profit.ts` (`buildProductProfit`, dùng chung lõi phân bổ `buildGoodsRevenueByKey` với DI-01b). Báo cáo nhập-xuất-tồn & lãi gộp lấy doanh thu/giá vốn từ hóa đơn theo DI-01 thay cho phiếu xuất kho; mỗi dòng có `actualCogs`, `fallbackCogs` (ước tính theo giá vốn hiện tại), `costStatus` ACTUAL/PARTIAL_FALLBACK/MISSING/NO_SALES, `reliable`. Phiếu xuất bán và phiếu trả hàng POS nay chụp `costPrice`. **Sửa kèm:** tồn đầu kỳ = tồn cuối − Σ biến động tồn tổng (trước đây bỏ qua RETURN/OPENING_BALANCE, cộng nhầm DAMAGE change 0, tính cả chuyển kho). Test: đối chiếu Σ actualCogs = cogs DI-01, Σ doanh thu = DI-01 không ship; hoàn khác kỳ; hàng hỏng; fallback/missing; tồn đầu kỳ với trả hàng/chuyển kho. **Còn:** UI hiển thị `costStatus` trong Reports (DI-02b-UI, cần mockup); Mongo integration; AI tool chỉ xếp hạng 100 sản phẩm đầu |
| DI-07 | Sửa đối soát tài chính: chỉ lấy phiếu thu/chi bán hàng và hoàn tiền | TESTED (unit, 2026-12-16) | DI-01 | Dùng doanh thu DI-01; cash basis chỉ phiếu bán/thu nợ/hoàn đã ghi sổ, giữ dấu và ngày phiếu đảo; không suy đoán cash từ đơn; metadata giới hạn dữ liệu | Fixture lương/NCC/góp vốn, installment, đảo thu/hoàn, postedAt, ship; Mongo integration BLOCKED |
| DI-11 | Đảo phiếu thu/chi phải khôi phục công nợ NCC/khách | TESTED (unit, 2026-12-17) | — | Đảo phiếu trả NCC thì công nợ quay về chưa trả, trong cùng transaction, idempotent | 13 test giả lập Mongo (pay/collect → reverse, retry key, đồng thời, rollback, lệch dữ liệu, công nợ hủy, phiếu tay, đảo phiếu đảo) + 4 Vitest. **Còn:** integration trên replica set (BLOCKED: không có Docker/Mongo) |
| DI-11b | Đảo phiếu/thanh toán công nợ chạy tiếp khi không mở được session (ghi rời rạc, không rollback) | TESTED (unit, 2026-12-21) | DI-11 | `onTransactionUnavailable`: production → 503 cho `createEntry`/`reverseEntry`/`paySupplier`/`collectCustomerPayment`/`cancelReceivable` (cùng chính sách NEW-012 của kho); dev/test vẫn chạy không transaction + log cảnh báo. Thêm: `WriteConflict`/TransientTransactionError → 409 thay vì 500 (`rethrowIfWriteConflict`) |
| DI-11c | Phiếu đảo chiều IN không cập nhật số dư quỹ khi sổ quỹ bị khóa giữa chừng mà không báo lỗi | TESTED (unit, 2026-12-21) | DI-11 | Ném lỗi khi `!updatedAccount` với mọi chiều; transaction rollback |
| DI-11d | `cancelReceivable` ghi đè (read-modify-save) khi chạy đồng thời với đảo phiếu thu → dư nợ tín dụng lệch | TESTED (unit, 2026-12-21) | DI-11 | Hiện **không có nơi gọi** (không endpoint) nên chưa xảy ra thực tế. Đã sửa: CAS theo `remainingAmount` + giải phóng dư nợ trong cùng transaction; đọc cũ → 409 |
| DI-11e | Nhánh E11000 của reverseEntry trả phiếu không liên quan khi idempotency key bị dùng cho phiếu khác | TESTED (unit, 2026-12-21) | DI-11 | Kiểm `reversalOf === id`, không khớp → 409 |
| DI-11f 🔑 | Đảo phiếu POS_REVENUE/REFUND/COD không hoàn tác đơn POS, ca, COD reconciliation | NOT STARTED | Chính sách kế toán | Tạm chặn đảo các loại phiếu này cho đến khi có quy tắc nghiệp vụ |
| SEC-HIST-01 🔑 | Xác nhận đã thu hồi Atlas password + Gemini key từng bị commit | BLOCKED | Chủ dự án (quyền Atlas/Google Cloud) | Chủ dự án xác nhận bằng văn bản | — |
| SEC-02 | Test liệt kê route không guard, so với allowlist public | TESTED (unit, 2026-12-17) | — | CI fail khi có route mới không guard và chưa vào allowlist | `public-route-allowlist.spec.ts` + `public-routes.allowlist.ts` (55 route có lý do). **Phát hiện & sửa:** webhook `POST /sales-channels/webhooks/:provider` bỏ qua chữ ký và dùng secret hardcode → fail-closed với `SALES_CHANNEL_WEBHOOK_SECRET` (10 test). **Còn:** đặt secret trên Render khi bật TikTok Shop; trình giả lập webhook trong Admin chỉ chạy ngoài production; `recommendations/personalized` thiếu OptionalJwt nên không cá nhân hóa |

## P1 — Trí tuệ kinh doanh cốt lõi

| ID | Việc | Trạng thái | Dependency | Ghi chú |
|---|---|---|---|---|
| DI-05 | Tốc độ bán trong đề xuất nhập: cộng đơn online đã ghi nhận, dùng `baseQuantity` | TESTED (unit, 2026-12-21) | DI-01 ✔ | `getReorderSuggestions` cộng POS (quy về đơn vị cơ bản, trừ hàng trả theo đơn vị bán) + đơn online đã ghi nhận theo điều kiện DI-01 (không hủy/hoàn; đã thanh toán hoặc đã giao; ngày = `revenueRecognizedAt`, đơn cũ dùng `createdAt`). Hàm thuần `reports/reorder-velocity.ts`. **Còn:** lead time vẫn cố định 3 ngày (PROC-01), tồn an toàn/mùa vụ (INV-FC-01); chưa chạy trên Mongo thật; đơn Sỉ (POS wholesale) đã nằm trong POS |
| DI-04 | Đồng bộ `WarehouseStock` với mọi luồng bán/nhập/trả/kiểm kê | NOT STARTED | Quyết định Q4 | **Điều kiện bắt buộc trước khi tắt `SINGLE_WAREHOUSE_MODE`.** Hiện chạy 1 kho nên chưa gây sai số |
| DI-06 | Sửa tính hàng đang về theo PO (đơn vị cơ bản) | TESTED (unit, 2026-12-21) | — | **Đã xác minh là lỗi thật:** `goods-receipts.service.ts` cộng `receivedQuantity` theo đơn vị cơ bản nhưng báo cáo lấy `(orderedQuantity − receivedQuantity) × ratio`. Nay dùng `baseQuantity − receivedQuantity` (PO cũ thiếu `baseQuantity` suy ra từ `orderedQuantity × ratio`). Ví dụ 10 thùng×24, nhận 48 cái → còn 192 (trước đó cho 24×(10−48)→0) |
| INV-FC-01 | Baseline dự báo: trung bình động có trọng số mùa vụ, tồn an toàn, ROP từ lead time thật | NOT STARTED | DI-05, DI-06, lead time thật từ PO/GR | Không dùng LLM để dự báo; cần backtest |
| PROC-01 | Lead time và tỷ lệ giao đúng hạn của NCC từ PO ↔ GR thực tế | TESTED (unit, 2026-12-21) | — | `reports/lead-time/` (hàm thuần + `SupplierLeadTimeService`) + `GET /reports/supplier-lead-times`. Bắt đầu = SENT (thiếu → approvedAt), kết thúc = phiếu nhập hoàn tất; nhận đầu tiên báo riêng; loại PO hủy/dữ liệu sai/ngoài cửa sổ; đúng hạn theo cuối ngày dự kiến giờ VN. Đủ mẫu (env, mặc định 3) → HISTORY, thiếu → DEFAULT 3 ngày (giả định). Đề xuất nhập hiển thị lead time + nguồn, **chưa** đưa vào suggestedQty (INV-FC-01). **Còn:** Mongo integration; ngưỡng mẫu/mặc định cần chủ cửa hàng duyệt; NCC chính của sản phẩm vẫn là NCC đầu tiên trong danh sách |
| PROC-02 | Lịch sử giá nhập: báo giá ↔ PO ↔ thực nhập, cảnh báo biến động | NOT STARTED | PROC-01 | Có module Supplier Quotations (PUR-02) |
| DOC-AI-01 | Đọc hóa đơn nhập Excel/XML → phiếu nhập nháp + màn đối chiếu | NOT STARTED | Mẫu file thật từ NCC 🔑 | Ưu tiên parser trước OCR/LLM |
| ACC-01 🔑 | Đặc tả kế toán (CoA, bút toán, kỳ) | BLOCKED (đang khảo sát) | Chế độ kế toán áp dụng (TT133/TT200?) | Theo `docs/ACCOUNTING_TAX_REQUIREMENTS.md` |
| DI-12 | `roundVnd()` dùng chung, `@IsInt` cho mọi số tiền, sửa múi giờ `setHours` | IN PROGRESS (chia nhỏ 21/12) | — | Chia thành DI-12-TZ, DI-12-RND, DI-12-VAL, DI-12-PER, DI-12-COMPAT bên dưới |
| DI-12-TZ | Bộ lọc khoảng ngày theo giờ VN, không theo múi giờ server | TESTED (unit, 2026-12-21) | — | `vnRangeStart/vnRangeEnd` (`common/utils/date-range.util.ts`) thay 9 chỗ `new Date(x)` + `setHours(23,59,59,999)` ở sổ quỹ, công nợ NCC/khách (hạn), PO, phiếu nhập, trả NCC, kiểm kê, lịch sử kho, POS. Trước đây trên server UTC: ngày bắt đầu bỏ sót 0h–7h VN, ngày kết thúc lấn 7 giờ sang hôm sau. `OrdersService.getGrowthStats` (deprecated, không còn nơi gọi) chưa sửa |
| DI-12-RND | `roundVnd()` dùng chung (`common/utils/money.util.ts`, nửa xa số 0); áp tại POS: đơn giá áp dụng, giá trị dòng, chiết khấu dòng, chiết khấu đơn theo số tiền | UNIT TESTED (21/12) | — | `netUnitPrice` **cố ý không làm tròn** (hoàn trả từng phần đã `Math.round` + trả hết hoàn phần còn lại, tổng hoàn = số đã thu). Mutation đã bắt cả 2 điểm. Còn lại: đơn online (giá SP nhập lẻ được do `product.dto` chỉ `@IsNumber`), công nợ — làm cùng DI-12-COMPAT |
| DI-12-VAL | `@IsInt`/`Min(0)` cho số tiền nhập tay ở tài chính: `openingBalance`, `CreateCustomerReceivableDto.totalAmount/creditLimit`, `creditLimit` hồ sơ tín dụng (tạo/sửa) | UNIT TESTED (21/12) | — | `finance-money.dto.spec.ts` (mutation đã bắt). **Chưa áp** cho COD (`codAmount` lấy từ `order.total` — chờ DI-12-COMPAT xác nhận tổng đơn là số nguyên), POS, giá/khuyến mãi, landing page, marketing: các trường này có thể nhận giá trị do hệ thống tính → làm sau DI-12-RND |
| DI-12-PER | Kỳ báo cáo (tháng/quý/năm) theo lịch VN dùng chung | NOT STARTED | DI-12-TZ | Gom logic kỳ đang rải ở reports/revenue |
| DI-12-COMPAT | Dữ liệu tiền lẻ đã lưu: audit chỉ đọc số bản ghi có số tiền không nguyên | NOT STARTED | DI-12-RND | Không sửa dữ liệu khi chưa duyệt |
| DI-08 | Biên bản chốt ca lưu đúng `cashRefunded/transferRefunded` | TESTED (unit, 2026-12-17) | — | Bản ghi hoàn POS mới lưu `debtReliefAmount/cashRefundAmount/refundAccountType`; báo cáo ca tách hoàn từ két / quỹ khác / trừ nợ; biên bản lưu doanh số gộp + hoàn tách riêng + `debtReliefRefunded`. Bản ghi cũ giữ cách tính cũ. `cashTotal/transferTotal/totalRefundedAmount` giữ nguyên ý nghĩa. **Thay đổi hành vi có chủ đích:** hoàn đơn bán nợ chi từ két giờ trừ vào tiền két dự kiến (trước đây bị tính là chuyển khoản). **Còn:** biên bản trước 17/12 lưu `cashSales` ròng và hoàn = 0, không sửa ngược; integration Mongo |
| AI-TOOL-02 | Công cụ AI: công nợ quá hạn (aging), tồn lâu/chậm bán | NOT STARTED | DI-11 ✔ (unit) | Quyền MANAGE_FINANCE / MANAGE_INVENTORY. Công nợ đã đảo trước 17/12 vẫn sai cho đến khi đối soát dữ liệu cũ (xem DI-11-DATA) |
| DI-11-DATA 🔑 | Rà các phiếu trả NCC/thu nợ đã bị đảo **trước** khi có DI-11 (công nợ vẫn ghi đã trả) | IN PROGRESS — audit chỉ đọc + dry-run TESTED (unit, 2026-12-21) | DI-11 | `GET /finance/audits/reversal-debt` (MANAGE_FINANCE): phân loại ALREADY_RESTORED / NEEDS_RESTORE (kèm before/after cộng dồn, dư nợ cần cộng) / NEEDS_REVIEW (NO_DEBT_LINK, AMOUNT_MISMATCH, DEBT_CANCELLED, DEBT_DELETED, INSUFFICIENT_PAID). Kế hoạch backup/sửa/rollback: `DEPLOYMENT_AND_RECONCILIATION_RUNBOOK.md` §5. **Chờ:** chạy audit trên dữ liệu thật + chủ cửa hàng duyệt danh sách; script sửa chưa viết |
| AI-EVAL-01 | Bộ câu hỏi chuẩn + đáp án kỳ vọng từ fixture DB; đo grounding, từ chối đúng, chi phí/câu | NOT STARTED | AI-COP-01 | Chạy thủ công/định kỳ, không chạy trong CI mặc định (tốn tiền) |

## P2 — Trải nghiệm sản phẩm
| ID | Việc | Trạng thái | Ghi chú |
|---|---|---|---|
| SHOP-AI-01 | Tìm kiếm tiếng Việt không dấu, ISBN, sau đó semantic search | NOT STARTED | Kiểm tra index text hiện có trước |
| SHOP-AI-02 | Thay ChatWidget soạn sẵn bằng trợ lý mua sắm có công cụ catalog công khai (giá/tồn do backend xác nhận) | NOT STARTED | Công cụ riêng, không dùng chung công cụ nội bộ |
| MOB-BIZ-01 | Không gian nhân viên trên mobile (dashboard, quét mã, kiểm kê) | NOT STARTED | Cần duyệt phạm vi |
| UX-01 | Loading/empty state cho OptimizationCenter, SalesChannels; token màu thay cho `#dc2626` | NOT STARTED | — |
| DI-04 🔑 | Đa kho thật hoặc khóa chế độ một kho | BLOCKED | TASK-016: có dùng nhiều kho không? |

## P3 — Nâng cao
AI Operations (cảnh báo bất thường), Workflow có phê duyệt (Level 3–4), ML nâng cao: **NOT STARTED**. Chỉ làm sau khi P0/P1 có số liệu đáng tin.

## Workforce — bổ sung 2026-12-16, không thay thế P0 hiện hữu

| ID | Việc | Trạng thái | Dependency / nghiệm thu |
|---|---|---|---|
| WF-AUDIT-01 | Audit nguồn dữ liệu và kế thừa kiến trúc | IMPLEMENTED (source audit) | WORKFORCE_CURRENT_STATE_AUDIT; chưa xác minh DB thật |
| WF-SEC-01 | Chặn IDOR chi tiết POS Shift | TESTED (unit) | Query theo cashier STAFF; ADMIN/SUPER_ADMIN theo quyền hiện hữu; còn HTTP/JWT E2E |
| WF-HR-01 | Employee profile liên kết User | IN PROGRESS (backend cơ bản) | Có CRUD hạn chế + self, unique code/user, transaction audit; chưa contract/compensation/quyền HR theo scope/UI |
| WF-ATTR-01 | Sales attribution có lịch sử/revision | IN PROGRESS (backend) | Có DRAFT/APPROVED, policyReference do admin xác nhận, ≤100%, CAS, audit, unallocated; chưa KPI/commission consumer hoặc UI |
| WF-TIME-01 | Schedule/attendance/leave/overtime/self-service | DESIGNED | HR; approval + audit, không suy ra giờ công từ POS |
| WF-KPI-01 | KPI retail/wholesale theo vị trí | DESIGNED | DI-01b/02/08/11, attribution, targets/weights được duyệt; thiếu dữ liệu/target 0 rõ ràng |
| WF-B2B-01 | Territory/assignment/visits/pipeline/quotation | DESIGNED | Kế thừa CRM/Pricing/Credit/POS; scope khách hàng |
| WF-COM-01 | Commission policy + accrual/adjustment/reversal | DESIGNED | KPI/attribution, DI-11; policy được duyệt; unique source event; refund/retry/partial collection |
| WF-PAY-01 | Payroll period/workflow/payslip | DESIGNED | HR/time/commission; xác minh pháp lý + chính sách; lock, adjustment, ownership, idempotency |
| WF-FIN-01 | Payroll payable/posting/payment | DESIGNED | Payroll + ACC-01; phân biệt chi phí và cash SALARY_EXPENSE |
| WF-UI-01 | Trung tâm nhân sự/hiệu suất | NOT STARTED | Mockup phải duyệt trước implementation; bộ lọc và drill-down nguồn |
| WF-MOB-01 | Workspace nhân viên Flutter | NOT STARTED | API theo quyền + duyệt UI; giữ Mobile Commerce |
| WF-AI-01 | Workforce BusinessTools read-only | DESIGNED | Service số liệu đã nghiệm thu; scope/minimization; không LLM tính lương |

Business rules, quyết định còn thiếu và test matrix: `WORKFORCE_ARCHITECTURE.md`. Không đánh dấu engine hoàn thành chỉ vì có thiết kế.
