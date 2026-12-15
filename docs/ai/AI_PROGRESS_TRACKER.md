# AI_PROGRESS_TRACKER

> Cập nhật sau **mỗi nhóm công việc** để phiên AI sau tiếp tục được mà không phải phân tích lại từ đầu.
> Đọc kèm: `AI_CURRENT_STATE_AUDIT.md` (hiện trạng), `AI_TECHNICAL_BACKLOG.md` (việc cần làm), `AI_ARCHITECTURE.md` (code AI).

## Điểm bắt đầu cho phiên tiếp theo

1. `git status` — có 3 file test frontend người dùng đang sửa dở và stash `wip_uncommitted_from_c74d75d3`: **không đụng vào**.
2. Thay đổi của phiên 2026-12-15 **chưa commit** (xem danh sách file bên dưới). Hỏi người dùng trước khi commit.
3. Việc nên làm tiếp, theo thứ tự:
   1. **AI-UI-01:** làm mockup màn Trợ lý AI trong Admin, **trình duyệt trước** rồi mới code.
   2. **DI-11:** đảo phiếu khôi phục công nợ. Độc lập, không cần quyết định kinh doanh.
   3. **DI-01-UI** đã làm (chờ người dùng xem trên trình duyệt). Tiếp theo **DI-07** (đối soát) và **DI-01b**.
   4. **DI-05 / DI-06:** sửa đề xuất nhập hàng, tiền đề cho dự báo.

## Trạng thái theo phase

| Phase | Trạng thái | Ghi chú |
|---|---|---|
| 00 Audit | TESTED | Baseline + feature matrix + danh sách lỗi có ID |
| 01 Central AI Foundation | IMPLEMENTED + TESTED (unit) | Gateway, provider Gemini, usage log, hạn mức. Chưa VERIFIED với key thật |
| 02 Data Integrity | IN PROGRESS | DI-03, DI-01 (backend) TESTED; DI-01-UI, DI-07, DI-11… NOT STARTED |
| 03 Business Copilot (read-only) | IMPLEMENTED + TESTED (unit, backend) | Chưa có UI; chưa có eval |
| 04–11 | NOT STARTED | — |
| 12 UI/UX & Mobile | NOT STARTED | Chỉ sửa hiển thị giá landing page |
| Nghiên cứu sản phẩm bên ngoài (mục 5) | NOT STARTED | Chưa đọc tài liệu Shopify/Odoo/MISA…, không có nguồn nào được trích |

## Nhật ký

### 2026-12-15 — Phiên 2 (Claude Code): DI-01 + các quyết định của chủ cửa hàng
**Quyết định đã chốt:** Q1 (admin bật/tắt phí ship, hoàn trừ ngày hoàn), Q3 (giữ đồng hồ đếm ngược, MKT-AI-02 đóng), Q4 (1 kho, giữ khả năng đa kho). Key Gemini hiện tại chỉ để test.

**Đã làm**
- `reports/revenue/revenue-metrics.ts` (hàm thuần) + `revenue-metrics.service.ts`: nguồn doanh thu chung cho dashboard, `getRevenue`, `getSummary`, công cụ AI.
- `ReportSetting` (collection `reportsettings`) + `ReportSettingsService` + `GET /reports/settings` (VIEW_REPORTS), `PATCH /reports/settings` (thêm `RolesGuard` ADMIN). Lưu lịch sử thay đổi (tối đa 50).
- Công cụ AI `get_revenue_summary`: định nghĩa theo DI-01, trả `revenueIncludesShipping`, `shippingFee`, hoàn theo ngày.
- `SINGLE_WAREHOUSE_MODE=true` trong `backend/.env.example`, `VITE_SINGLE_WAREHOUSE_MODE=true` trong `frontend/.env.example`.

**Kiểm chứng**
- Jest các module reports/ai/pos/landing-pages/guards: PASS 242/242. `tsc --noEmit`: PASS. `npm run build`: PASS. ESLint các file của phiên: 0 lỗi.
- Jest toàn bộ: 4 test Excel trong `products.service.spec.ts` FAIL do thay đổi đang làm dở **không thuộc phiên này** (`products.service.ts`, `src/common/excel/`).
- Integration với Mongo thật: BLOCKED (không có Docker/Mongo local).

**Giao diện (sau khi mockup được duyệt):** `frontend/src/components/RevenueDefinitionCard.vue`, `Reports.vue`, `report.service.ts` + 2 file test. Vitest toàn bộ PASS 497/497; typecheck, lint, build PASS.

**Việc tiếp theo:** DI-01b, DI-07. Trên Render cần đặt `SINGLE_WAREHOUSE_MODE=true`.

### 2026-12-15 — Phiên 1 (Claude Code)
**Đã làm**
- Audit Phase 00 (4 sub-agent đọc code song song; các điểm High được kiểm lại trực tiếp).
- AI Engine: `backend/src/modules/ai/` (Gateway, GeminiProvider, AiUsageLog, BusinessToolRegistry, 6 công cụ báo cáo, CopilotService, grounding, controller `/api/ai/*`).
- AI-01 + MKT-AI-01: Landing Page AI qua Gateway; bỏ đánh giá giả, giá gốc bịa, badge "giảm 50%"; frontend chỉ hiện % tiết kiệm khi có giá gốc thật.
- DI-03: reference sổ kho POS duy nhất cho bán đa đơn vị và hoàn nhiều đợt.
- Env mới (tùy chọn): `AI_GEMINI_MODEL`, `AI_ENABLED`, `AI_DAILY_REQUEST_LIMIT_PER_USER`, `AI_DAILY_TOKEN_BUDGET`.

**Kiểm chứng**

| Lệnh | Kết quả |
|---|---|
| `backend: npx jest` | PASS: 114 suite, 1389 test (baseline 107/1335) |
| `backend: npx tsc --noEmit` | PASS |
| `backend: npm run build` | PASS |
| `backend: eslint` (file đã đổi) | PASS: 0 lỗi |
| `frontend: npx vitest run` | PASS: 72 file, 485 test (baseline 71/482) |
| `frontend: npm run typecheck` / `build` | PASS |
| `frontend: npm run lint` | PASS: 0 lỗi; 4 warning có sẵn ở `ProductRecommendations.vue`, `OptimizationCenter.vue` |
| Backend e2e / integration Mongo thật | BLOCKED (máy local không có MongoDB/Docker) |
| Gọi Gemini thật | NOT RUN (không có key trong phiên; không yêu cầu key) |

**File tạo mới**
- `backend/src/modules/ai/**` (module + 6 file spec)
- `backend/src/modules/pos/pos-ledger-reference.ts` (+ spec)
- `frontend/src/pages/customer/__tests__/LandingPagePriceDisplay.spec.ts`
- `docs/ai/AI_MASTER_PLAN.md`, `AI_CURRENT_STATE_AUDIT.md`, `AI_ARCHITECTURE.md`, `AI_TECHNICAL_BACKLOG.md`, `AI_PROGRESS_TRACKER.md`, `DEFERRED_INTEGRATIONS.md`

**File sửa**
- `backend/src/app.module.ts`, `backend/src/config/env.validation.ts`, `backend/.env.example`
- `backend/src/modules/landing-pages/{landing-page.service.ts, landing-page.controller.ts, landing-pages.module.ts, landing-page.service.spec.ts}`
- `backend/src/modules/pos/{pos.service.ts, pos.service.spec.ts}`
- `frontend/src/pages/admin/LandingPages.vue`, `frontend/src/pages/customer/LandingPageDetail.vue`
- `AGENTS.md` (bổ sung mục AI), `docs/PENDING_TASKS.md` (trỏ sang backlog AI)

**Rủi ro còn lại**
- DI-01: Copilot trả lời theo định nghĩa doanh thu hiện tại, có công bố giới hạn nhưng số vẫn lệch giữa các màn.
- Model mặc định `gemini-2.5-flash-lite` dựa trên tra cứu 12/2026; cần kiểm tra lại khi bật thật.
- Collection mới `aiusagelogs` có TTL index (tự xóa log sau ~400 ngày); chỉ chứa metadata.
