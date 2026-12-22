# AI_PROGRESS_TRACKER

> Cập nhật sau **mỗi nhóm công việc** để phiên AI sau tiếp tục được mà không phải phân tích lại từ đầu.
> Đọc kèm: `AI_CURRENT_STATE_AUDIT.md` (hiện trạng), `AI_TECHNICAL_BACKLOG.md` (việc cần làm), `AI_ARCHITECTURE.md` (code AI).

## Điểm bắt đầu cho phiên tiếp theo

### Checkpoint mới nhất — 2026-12-21 (DI-02b)

- DI-05/06 đã commit `b2ddf19` (review lại: công bố định nghĩa/giới hạn mới cho công cụ AI, thêm test hàng trả khác kỳ + PO cũ, mutation check DI-06).
- **DI-02b:** báo cáo nhập-xuất-tồn & lãi gộp (`getInventoryLedgerAndProfit`) lấy doanh thu và giá vốn theo sản phẩm từ `RevenueMetricsService.getProductProfit` (DI-01), tách `actualCogs` / `fallbackCogs` / dòng MISSING, `costStatus`, `reliable`. Phiếu xuất bán + phiếu trả POS chụp `costPrice`. Sửa tồn đầu kỳ (Σ biến động tồn tổng; bỏ chuyển kho và hao hụt vận chuyển `-VAR` — DI-04).
- **Hành vi đổi có chủ đích:** doanh thu theo sản phẩm giảm so với trước (trừ giảm giá cấp đơn, hoàn tiền theo ngày hoàn, chỉ đơn đã ghi nhận); giá vốn không còn lấy từ phiếu xuất kho; `summary.costFallbackTxCount/missingCostTxCount` giữ tên nhưng nay đếm theo dòng hàng bán (deprecated).
- **Audit độc lập DI-11 (21/12):** phát hiện DI-11b..f (xem backlog). DI-11b/c/d/e đã sửa + 5 test giả lập Mongo + 3 test util; mutation check từng bản sửa đều bị bắt. DI-11f 🔑 (đảo phiếu POS/COD không hoàn tác đơn/ca) chờ chính sách kế toán, chưa chặn.
- **Hành vi đổi (DI-11b):** production không mở được transaction → 503 cho ghi sổ quỹ/đảo phiếu/trả NCC/thu nợ/hủy công nợ. Atlas (replica set) không bị ảnh hưởng.
- **PROC-01 (21/12):** lead time NCC từ PO ↔ phiếu nhập (`reports/lead-time/`), endpoint `GET /reports/supplier-lead-times`, hiển thị trong đề xuất nhập với `leadTimeSource` HISTORY/DEFAULT. Tham số qua env (chưa duyệt). 8 test hàm thuần + 1 test tích hợp đề xuất nhập; jest toàn bộ PASS 130 suites / 1547 tests; build PASS.
- **Integration Mongo (21/12):** `backend/test/data-integrity.e2e-spec.ts` (4 test: DI-11 đảo + retry key, 5 đảo đồng thời, thu → đảo → hủy công nợ với dư nợ; đề xuất nhập với đơn online đã ghi nhận/hủy/COD, PO quy đổi đơn vị, lead time). CI tự chạy qua `npm run test:e2e` (job backend-ci, mongo:7 rs0). Local: biên dịch OK, chạy **BLOCKED** (ECONNREFUSED 127.0.0.1:27017). Chưa push nên **chưa có bằng chứng CI** → các mục vẫn TESTED (unit), không VERIFIED.
- **DI-11-DATA (21/12):** audit chỉ đọc + dry-run `GET /finance/audits/reversal-debt` (`finance/services/reversal-debt-audit*.ts`, 2 test). Kế hoạch backup/sửa/rollback ở runbook §5. Không ghi dữ liệu; script sửa chỉ viết khi có danh sách được duyệt.
- **DI-12 (21/12):** chia thành TZ / RND / VAL / PER / COMPAT (backlog). DI-12-TZ xong: `vnRangeStart/vnRangeEnd` thay 9 bộ lọc dùng giờ server; CASH-T03 cập nhật theo giờ VN (hành vi đổi có chủ đích). jest 132 suites / 1554 tests PASS, build PASS.
- DI-12-VAL (21/12): `@IsInt` cho số dư đầu kỳ, tổng tiền công nợ phải thu, hạn mức nợ; COD/POS/giá chưa áp (xem backlog). Jest finance 6 suites/105 tests PASS.
- DI-12-RND (21/12): `roundVnd()` + áp tại POS (đơn giá, dòng, chiết khấu). Jest 134 suites/1570 tests PASS.
- INV-FC-01 (21/12): nền tảng dự báo WMA + SS/ROP + backtest, trả `forecast` (applied=false) trong đề xuất nhập; tham số env `INV_FC_*` chờ duyệt. Jest 135 suites/1588 tests PASS (1 lần `config/trust-proxy.spec.ts` flaky khi chạy cả bộ, chạy lại PASS).
- DI-12-COMPAT (21/12): endpoint audit chỉ đọc `GET /finance/audits/non-integer-money` + e2e Mongo (CI). Jest 136 suites/1595 tests PASS.
- DI-12-PER (21/12): ngày VN cho growth `day` + gom khách mới; jest chạy TZ=UTC. Jest 136 suites/1598 tests PASS.
- CHN-STK-01 (21/12): đơn TikTok lưu đúng schema + trừ/hoàn tồn trong transaction; lifecycle không cộng tồn cho đơn sàn cũ. Jest 138 suites/1635 tests PASS.
- WF-TIME-01a (21/12): chấm công nền tảng (subagent triển khai, phiên chính review + sửa 2 lỗi: race nhập tay trùng giờ, duyệt khi thiếu hồ sơ). Jest 138 suites/1636 tests PASS.
- DI-04 bước an toàn (21/12): mặc định một kho; bộ lọc sổ kho dùng chung cho báo cáo + đối soát. Jest 139 suites/1657 tests PASS.
- DI-TX-01 (22/12): trả NCC + duyệt kiểm kê fail-closed khi không có transaction; tab bên cạnh làm, phiên chính review + cherry-pick. SEC-CHN-01 (22/12): mã hóa token kênh bán + mạng xã hội bằng AES-GCM IV ngẫu nhiên. Sửa test reports.accuracy hỏng mỗi sáng trước 10 giờ VN. Jest 140 suites/1670 tests PASS.
- 22/12: đẩy lên main (fast-forward, bỏ dòng Co-Authored-By theo yêu cầu). Thêm e2e CHN-STK-01; INT-3P-01 (bên thứ ba để sẵn cấu hình); MOB-SYNC-01 (tab bên cạnh, đã review). WF-TIME-01b đã tích hợp (tab bên cạnh làm, phiên chính review + viết e2e). WF-TIME-01c + quyền điều chỉnh của SUPER_ADMIN đã tích hợp. Chạy toàn bộ bước CI backend trên Mongo replica set local (Docker, cổng 27018, container tạm): unit 1747, root spec 36, e2e 40/40, lint, build PASS. Sửa fixture e2e (thiếu orderCode/slug/receiptCode) — các e2e đợt này trước đó chưa từng chạy được trên CI. CI main lỗi 2 lần và đã sửa: (1) lint vượt trần 3500 cảnh báo; (2) `globalSetup` Jest không tìm thấy khi CI chạy `--rootDir .` → chuyển cấu hình sang `jest.config.js`. WF-TIME-01b: agent bị dừng giữa chừng, bản nháp chưa review trong worktree `agent-a784d528b3fae2c1c`, không tích hợp.
- **Tiếp theo:** review/tích hợp các nhánh trên; WF-TIME-01c (nghỉ phép, tăng ca); AI-TOOL-02.
- **CI:** `ci.yml` đã chạy Mongo replica set thật và `npm run test:e2e` (mọi `test/*.e2e-spec.ts`); mẫu: `backend/test/sprint4-regression.e2e-spec.ts`. Local: Docker daemon tắt, không có mongod → BLOCKED.
- **SEC-HIST-01 (audit repo 21/12):** HEAD sạch; bí mật chỉ còn trong lịch sử (`0fd5bc4`, `bd09e67`, đã có trên GitHub và GitLab). CI có gitleaks quét toàn lịch sử. Việc cần chủ dự án: đổi mật khẩu Atlas + rà IP allowlist/log, revoke key Google, cập nhật secret deploy; viết lại lịch sử cần duyệt force-push (tùy chọn sau khi đã rotate).

| Lệnh | Kết quả |
|---|---|
| `backend: npx jest --testTimeout=15000 --silent` | **PASS 128 suites / 1531 tests** |
| `backend: npx tsc --noEmit`, `npm run build` | PASS |
| ESLint `src/modules/reports`, file POS/AI thay đổi (`--quiet`) | PASS 0 errors |
| Mongo integration / trình duyệt | BLOCKED / NOT RUN |

### Checkpoint — 2026-12-21 (DI-05, DI-06)

- Nhánh `feat/admin-row-actions-mobile-polish` đã fast-forward lên `origin/main` (`0dddc30`); giữ nguyên 3 file spec frontend người dùng đang sửa dở (`CustomersContract`, `DocumentsContract`, `WarehousesContract`). Chưa commit/push.
- **DI-06 (lỗi thật):** hàng đang về theo PO bị tính sai vì `receivedQuantity` đã ở đơn vị cơ bản nhưng báo cáo nhân thêm `conversionRatio`. Nay `pendingPoBaseQuantity` = `baseQuantity − receivedQuantity`.
- **DI-05:** tốc độ bán 7/30/90 ngày cộng thêm đơn online đã ghi nhận (điều kiện DI-01) và quy POS về đơn vị cơ bản. Mã mới: `backend/src/modules/reports/reorder-velocity.ts` (+ spec); sửa `reports.service.ts` `getReorderSuggestions`.
- **Hành vi đổi có chủ đích:** `dailyRunRate`/`urgency`/`suggestedQty` có thể tăng với sản phẩm bán nhiều online; `pendingPOQty` thay đổi với PO đặt theo thùng/hộp đã nhận một phần.
- **Còn mở:** PROC-01 (lead time thật), INV-FC-01 (tồn an toàn/mùa vụ), Mongo integration, DI-02b, DI-11-DATA 🔑, AI-UI-01 (chờ mockup), DI-12.

| Lệnh | Kết quả |
|---|---|
| `backend: npx jest --testTimeout=15000 --silent` | **PASS 127 suites / 1524 tests** (trước đó 126/1512) |
| `backend: npx tsc --noEmit` | PASS |
| ESLint 4 file thay đổi (`--quiet`) | PASS 0 errors |
| `git diff --check` | FAIL chỉ ở 3 file spec frontend của người dùng (dòng trống cuối file, có sẵn); file của phiên này sạch |
| Mongo integration / HTTP E2E / trình duyệt / frontend / mobile | NOT RUN (phạm vi backend; không có Mongo/Docker) |

### Checkpoint — 2026-12-17 (hợp nhất DI-01b Codex + Claude, nhánh `merge/di01b-unified`)

Nhánh tạo từ `ebac566` (Codex, `feat/di11-di08-sec02`) trong worktree `tt-wt-di01b`, áp phần việc Claude làm trên `c97aedf`. Chưa commit/push/merge.

- **Giữ của Codex:** cửa sổ kỳ `growthWindows` (N ngày lịch VN gồm hôm nay, kỳ trước cùng thời lượng), `normalizeGrowthRange`, `ReportsService.getGrowth` + `growth` cấp cao nhất trong `/reports/summary`, doanh thu danh mục theo DI-01, `@deprecated` cho `getGrowthStats`.
- **Giữ của Claude:** kỳ trước = 0 → `null` + `NO_BASELINE`; kỳ trước âm → `null` + `NEGATIVE_BASELINE` (bỏ quy ước 100% và mẫu số |kỳ trước|). `getGrowth` và `kpis` thêm `revenueGrowthStatus/ordersGrowthStatus`. `getGrowth(range, now?)` nhận `now` để test. Bỏ `getRevenueGrowth`/`kpis.growth` (trùng với `getGrowth`).
- **DI-02 (một phần):** `missingCostLines` trong RevenueDayRow/RevenueTotals; báo cáo lợi nhuận theo sản phẩm có `costFallbackTxCount/missingCostTxCount` + `limitations`; công cụ AI công bố giới hạn.
- **FIN-AUD-16:** `checkCreditEligibility` chỉ coi UNPAID/PARTIALLY_PAID còn nợ là quá hạn.
- Không có client nào đọc `*GrowthRate` (Admin `Reports.vue` gán nhưng không render; Flutter không dùng) → đổi sang `null` không làm vỡ giao diện.
- **Còn mở:** DI-02b (lợi nhuận theo sản phẩm theo DI-01; phiếu xuất POS không ghi costPrice), FIN-AUD-20 (kỳ tính AOV, chờ chủ cửa hàng), review độc lập DI-11/DI-08/SEC-02, DI-11b/11c/12, Mongo integration.

| Lệnh (worktree, nhánh hợp nhất) | Kết quả |
|---|---|
| `npx jest --testTimeout=15000 --silent` | **PASS 126 suites / 1512 tests** (Codex `ebac566`: 125/1504; +1 file, +8 test; assertion growth 100%/|kỳ trước| của Codex sửa theo quy ước null) |
| `npx tsc --noEmit` | PASS |
| ESLint các file thay đổi | PASS 0 errors (124 warning `any` có sẵn) |
| `git diff --check` | PASS |
| Mongo replica set / HTTP E2E / trình duyệt | BLOCKED / NOT RUN (Docker daemon tắt, không có mongod) |

### Checkpoint — 2026-12-17 (DI-01b, Codex `ebac566`)

- **Tăng trưởng:** `ReportsService.getGrowth(range)` thay `OrdersService.getGrowthStats` trong `/reports/summary`. Doanh thu/số đơn từ `RevenueMetricsService` (Online + POS + Sỉ). Kỳ theo giờ VN: N ngày lịch gồm hôm nay; kỳ trước cùng thời lượng (so cùng kỳ). ~~Kỳ trước = 0 giữ quy ước 100/0; mẫu số |kỳ trước|.~~ (đã thay ở bản hợp nhất, xem checkpoint trên) Response thêm `growth` (kỳ, doanh thu, số đơn, định nghĩa), `kpis.*GrowthRate` giữ tên.
- **Danh mục:** `RevenueMetricsService.getCategoryRevenue` + hàm thuần `revenue/category-revenue.ts`. Chỉ tiền hàng; online (tổng − ship) chia theo đơn giá × SL; POS chia theo thành tiền dòng; hoàn trừ vào ngày hoàn; làm tròn phần dư lớn nhất. Mỗi dòng thêm `sales`, `refund` (bổ sung, không đổi `category/revenue`). Danh mục POS lấy theo danh mục hiện tại của sản phẩm. Hành vi đổi: online không còn cộng phí ship vào danh mục và đã trừ hoàn tiền; tên dự phòng POS "Văn Phòng Phẩm & Khác" → "Khác".
- Công cụ AI `get_category_revenue` công bố định nghĩa/giới hạn mới.
- **Tiếp theo:** DI-05/06, DI-11-DATA 🔑, Mongo integration. AI-UI-01 chờ duyệt mockup.

### Checkpoint — 2026-12-17 (DI-11, DI-08, SEC-02)

- Baseline `main` = `origin/main` tại `c97aedf`. Giữ nguyên `backend/src/modules/data-exchange/data-exchange.service.ts` (người dùng sửa dở, không commit).
- **DI-11:** `reverseEntry` khôi phục công nợ NCC/khách sỉ trong cùng transaction: tìm qua `paymentHistory/collectionHistory.cashEntry`, `$inc` ngược có điều kiện, đánh dấu `reversedAt/reversalEntry(Code)`, tính lại trạng thái, cộng lại `currentExposure`. Từ chối: công nợ đã hủy, lệch số tiền, đảo "phiếu đảo" của lần trả/thu nợ. Response thêm `debtAdjustment`. Màn Sổ quỹ: idempotency key cho mỗi lần đảo, thông báo số đã cộng lại, tải lại công nợ.
- **DI-08:** bản ghi hoàn POS lưu `debtReliefAmount/cashRefundAmount/refundAccountType`; báo cáo ca tách hoàn từ két / quỹ khác / trừ nợ; biên bản lưu doanh số gộp + hoàn tách riêng + `debtReliefRefunded`. Bản ghi cũ giữ cách tính cũ.
- **SEC-02:** allowlist 55 route public + test. Sửa lỗ hổng webhook kênh bán (fail-closed, env mới `SALES_CHANNEL_WEBHOOK_SECRET`).
- Không chạy migration/seed, không ghi DB thật, không deploy. Commit lên nhánh riêng theo yêu cầu người dùng.
- **Tiếp theo:** DI-11-DATA 🔑 (rà phiếu đã đảo trước 17/12), DI-01b, DI-05/06, Mongo integration cho DI-11/DI-08. AI-UI-01 vẫn chờ duyệt mockup.

**Kiểm chứng:** xem báo cáo phiên 17/12 (jest toàn bộ, tsc, build, lint, Vitest/typecheck/build frontend).

### Checkpoint mới nhất — 2026-12-16 (Workforce foundation)

- Đã fetch `origin`, fast-forward `main` tới `80c65a9`. Giữ nguyên thay đổi có sẵn ở `backend/src/modules/data-exchange/data-exchange.service.ts` và `.claude/`. Các mô tả working tree 15/12 bên dưới chỉ là lịch sử, không thay thế `git status` thực tế.
- DI-07: đối soát dùng RevenueMetrics DI-01 và phiếu bán/thu nợ/hoàn đã ghi sổ, signed reversals, postedAt; bỏ suy đoán cash theo đơn. API trả thêm nguồn/giới hạn. Không mở thêm tool AI cho đối soát.
- WF-SEC-01: chi tiết POS Shift lọc theo cashier STAFF; ca ngoài quyền trả 404.
- `workforce/` + AppModule: Employee cơ bản (User link, code, department/position/store labels, thời gian làm việc), self profile, attribution POS/ONLINE DRAFT → APPROVED, total ≤100%, CAS revision, audit append-only trong transaction. Chi tiết API: `WORKFORCE_ARCHITECTURE.md`.
- Admin-only cho quản lý và audit; STAFF chỉ self profile. Chưa contract/compensation, delegated HR/branch scope, time/KPI/commission/payroll, UI/mobile hoặc Workforce AI. Không tính tiền hay áp tỷ lệ lương/thưởng.
- Không chạy migration/seed, không ghi DB thật, không commit/push/deploy. Collections/index mới chỉ được khai báo trong code.
- Tiếp theo: Mongo integration cho query/unique indexes/transaction/rollback và HTTP JWT; tiếp tục DI-11, DI-01b/02/08 trước dữ liệu KPI; mở rộng HR theo dependency và chính sách ở backlog. UI cần mockup được duyệt.

**Kiểm chứng cuối nhóm (chạy sau khi hoàn thiện code theo yêu cầu):**

| Lệnh / phạm vi | Kết quả |
|---|---|
| `backend: npm.cmd test -- --runInBand --silent` | **PASS: 119 suites, 1450 tests** |
| `backend: npx.cmd tsc --noEmit` | **PASS** |
| `backend: npm.cmd run build` | **PASS** |
| ESLint file thay đổi của nhóm (`workforce`, AppModule, POS, Reports + specs) | **PASS: 0 errors** (`--quiet`; không khẳng định 0 warnings) |
| `backend: npm.cmd run lint` | **FAIL: 1 error, 3481 warnings**. Lỗi Prettier do hai dấu cách đầu dòng 1 ở `data-exchange.service.ts`, đã có trước phiên và giữ nguyên; không sửa phần người dùng đang làm |
| `git diff --check` | **PASS** |
| Mongo integration / transaction / unique indexes | **BLOCKED**: Docker daemon không hoạt động; không có mongod trong PATH |
| HTTP/JWT E2E; browser; Flutter; AI provider | **NOT RUN** trong nhóm backend này |

13 test mới Workforce kiểm quyền self/admin, whitelist, tài khoản hợp lệ, khoảng ngày, CAS, fail khi audit lỗi, online unallocated, salesperson khác cashier, tổng tỷ lệ/trùng/invalid, nguồn thật, locked record, approve/retry và DTO. Các unit dùng mock, không thay thế bằng chứng transaction rollback/concurrency trên Mongo thật. POS thêm 6 test ownership; Reports thêm 6 test đối soát và cập nhật 2 fixture theo DI-01.

### Ghi chú lịch sử 2026-12-15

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
