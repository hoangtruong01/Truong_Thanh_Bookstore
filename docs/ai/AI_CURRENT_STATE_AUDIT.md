# AI_CURRENT_STATE_AUDIT — Phase 00: Audit hiện trạng hệ thống

> **Ngày audit:** 2026-12-15 · **Commit gốc:** `6d25d87` (main) · **Người thực hiện:** AI agent (Claude Code)
> **Phạm vi:** backend NestJS, frontend Vue, mobile Flutter, CI/CD, tích hợp AI hiện có.
> **Cách đọc:** mỗi phát hiện có mức xác minh:
> - **✅ Đã xác minh**: agent đã đọc trực tiếp dòng code liên quan trong phiên này.
> - **🔎 Từ audit phụ**: do sub-agent đọc code báo lại, có file:line nhưng chưa được kiểm chéo từng dòng. Phải xác minh lại trước khi sửa.
>
> Tài liệu audit cũ (`docs/SECURITY_AUDIT_AND_FIX_REPORT.md`, `docs/AUDIT_REMAINING_TASKS.md`) **không** được coi là bằng chứng. Mọi nhận định dưới đây lấy từ code ở commit trên.

---

## 1. Baseline kiểm thử (trước khi sửa)

| Thành phần | Lệnh | Kết quả |
|---|---|---|
| Backend unit | `cd backend && npx jest` | **PASS**: 107 suite, 1335 test |
| Frontend unit | `cd frontend && npx vitest run` | **PASS**: 71 file, 482 test (đã gồm 3 file test người dùng đang sửa dở, chưa commit) |
| Backend e2e (`test/*.e2e-spec.ts`) | — | **BLOCKED** trên máy local: không có MongoDB replica set (Docker không chạy). CI có replica set. |
| Playwright / Flutter | — | **NOT RUN** trong phiên này |

Working tree lúc bắt đầu: 3 file test frontend đang sửa dở (`CustomersContract`, `DocumentsContract`, `WarehousesContract`.spec.ts) và 1 stash `wip_uncommitted_from_c74d75d3`. **Không đụng tới.**

## 2. Feature Matrix

Trạng thái: 🟢 Có và hoạt động tốt · 🟡 Có nhưng cần tối ưu · 🔴 Có nhưng tồn tại lỗi · 🟠 Có nhưng chưa hoàn chỉnh · ⚪ Chưa có · ⏸ Tạm hoãn · ❔ Chưa thể xác minh

| Phân hệ | Trạng thái | Căn cứ chính |
|---|---|---|
| Xác thực / RBAC | 🟢 | `PermissionsGuard` deny-by-default; test `route-coverage.spec.ts` quét mọi controller. Không có guard toàn cục: route không gắn guard thì public, test hiện tại không bắt trường hợp này. |
| Checkout online (trừ kho) | 🟢 | `deductStock` dùng `$inc` có điều kiện `stock >= qty` trong transaction (🔎). |
| POS bán hàng | 🔴 | Lỗi DI-03 (đã sửa trong phiên này, xem §3). |
| POS hoàn trả nhiều đợt | 🔴 | Lỗi DI-03 (đã sửa). Lỗi DI-08 chốt ca lưu sai trường hoàn tiền. |
| Tồn kho tổng (Product.stock ↔ Inventory) | 🟢 | Ghi cùng session; có `GET /inventory/reconcile` (🔎). |
| Đa kho (WarehouseStock) | 🔴 | DI-04: chỉ điều chuyển kho ghi `WarehouseStock`. |
| Giữ hàng (reservation) | 🟠 | `reserveStock`/`releaseStock` là dead code; thực tế trừ kho ngay, tự hủy sau 24–48h (🔎). |
| Nhập hàng / PO / trả NCC | 🟡 | Có transaction; một số lỗi trùng dòng và lệch đơn vị (🔎 DI-09). |
| Kiểm kê | 🟡 | So với tồn chụp lúc tạo phiếu; cửa hàng bận rất khó duyệt (🔎 DI-10). |
| Báo cáo doanh thu | 🟡 | DI-01 đã chuẩn hóa ở backend (15/12/2026); tăng trưởng và doanh thu theo danh mục đã cùng định nghĩa (DI-01b, 17/12). |
| Lãi gộp theo sản phẩm | 🔴 | DI-02: doanh thu và giá vốn lấy từ hai tập dữ liệu khác nhau (🔎). |
| Đối soát tài chính (cash vs accrual) | 🔴 | DI-07: ghi đè dòng tiền bán hàng bằng toàn bộ sổ quỹ. |
| Sổ quỹ | 🟡 | Idempotency tốt; đảo phiếu đã khôi phục công nợ (DI-11, unit 17/12); đơn online không ghi sổ quỹ (🔎). |
| Công nợ NCC / khách sỉ | 🟡 | Có. Xem DI-11. |
| Kế toán kép (CoA, bút toán, sổ cái) | ⚪ | Không có (✅ grep không thấy). Đang ở bước đặc tả `ACC-01`. |
| Đề xuất nhập hàng `getReorderSuggestions` | 🔴 | DI-05 (chỉ tính POS), DI-06 (lệch đơn vị hàng đang về). |
| Landing Page AI | 🔴 | AI-01 (model đã bị Google tắt) và MKT-AI-01 (đánh giá giả, giá gốc bịa). **Đã sửa trong phiên này.** |
| AI Gateway / Copilot | ⚪ → 🟠 | Bắt đầu xây trong phiên này (xem `AI_ARCHITECTURE.md`). |
| Chat widget khách hàng | 🟠 | `frontend/src/components/ChatWidget.vue`: câu trả lời soạn sẵn bằng `setTimeout`, không gọi backend (🔎). |
| Marketing, Recommendations, Optimization Center, Sales Channels | ❔ | Chưa audit sâu trong phiên này. |
| Outbox | 🟡 | Chỉ dùng cho thông báo đơn hàng, chưa dùng cho kho/AI (🔎). |
| Thanh toán / Vận chuyển | ⏸ | Chờ thông tin xác thực, xem `DEFERRED_INTEGRATIONS.md`. |
| Mobile (Flutter) | 🟢 khách hàng · ⚪ nhân viên | App chỉ dành cho khách; chưa có không gian làm việc cho nhân viên (🔎). |
| CI/CD | 🟢 | Gitleaks, lint, unit, e2e (replica set), build, Playwright, Flutter; deploy Render/Vercel sau CI (🔎). |
| Audit log nghiệp vụ lưu DB | ⚪ | `security-audit.service.ts` chỉ ghi ra logger, không lưu (🔎). |

## 3. Danh sách vấn đề

Mức độ: **Critical / High / Medium / Low**. "Đã sửa" nghĩa là có code và test trong phiên này.

### AI-01: Landing Page AI gọi model đã bị tắt nên luôn trả về template · High · ✅ · **Đã sửa**
- **File:** `backend/src/modules/landing-pages/landing-page.service.ts`, `generateLandingPage()`
- **Nguyên nhân:** URL gắn cứng `models/gemini-1.5-flash`. Theo [trang deprecations của Gemini API](https://ai.google.dev/gemini-api/docs/deprecations), dòng 1.5 đã tắt từ 29/09/2025. Mọi lời gọi lỗi rồi im lặng rơi về template. API key nằm trong query string. Không có usage log hay hạn mức.
- **Ảnh hưởng:** tính năng "AI" thực chất không chạy; người dùng không biết.
- **Xử lý:** chuyển sang `AiGatewayService`. Model cấu hình qua `AI_GEMINI_MODEL`, key đi qua header, có hạn mức và usage log. Lý do dùng template được trả về trong `fallbackReason`.
- **Test:** `landing-page.service.spec.ts` (7 test mới), `gemini.provider.spec.ts`.

### MKT-AI-01: Landing page tự tạo đánh giá khách hàng giả và giá gốc không căn cứ · High · ✅ · **Đã sửa**
- **File:** `landing-page.service.ts` (`generateFallbackTemplate`, prompt AI); `frontend/src/pages/admin/LandingPages.vue`; `frontend/src/pages/customer/LandingPageDetail.vue`
- **Nguyên nhân:**
  - Template gắn cứng 2 lời khen 5 sao kèm tên người cụ thể.
  - Giá gốc mặc định là `giá × 1.5` (frontend thì mặc định 300.000đ).
  - Badge ghi "GIẢM GIÁ 50%".
  - Prompt yêu cầu AI tự viết testimonials.
  - Vì AI-01, **mọi landing page sinh ra đều dùng template này**.
- **Ảnh hưởng:** rủi ro pháp lý về quảng cáo gian dối, mất uy tín. Trang công khai còn hiện `Tiết kiệm NaN%` khi không có giá gốc.
- **Xử lý:**
  - Backend luôn trả `testimonials: []`.
  - Chỉ giữ `originalPrice` khi người quản trị nhập và giá trị đó lớn hơn giá bán.
  - Badge trung tính.
  - Frontend chỉ hiện giá gạch ngang và % tiết kiệm khi giá gốc > giá bán.
- **Test:** backend `landing-page.service.spec.ts`; frontend `LandingPagePriceDisplay.spec.ts`.
- **Chưa xử lý (cần chủ cửa hàng quyết định):** đồng hồ đếm ngược "Fake Scarcity Timer" ở `LandingPageDetail.vue` tự đặt lại mỗi lần truy cập; badge mặc định "GIẢM GIÁ DUY NHẤT TRONG HÔM NAY" khi trang không có `badgeText`. Ghi ở backlog MKT-AI-02.

### DI-03: POS bị hủy giao dịch khi bán cùng sản phẩm ở hai đơn vị tính, hoặc hoàn trả đợt 2 · High · ✅ · **Đã sửa**
- **File:** `backend/src/modules/pos/pos.service.ts`, `createPOSOrder()` (ghi SALE) và `refundPOSOrder()` (ghi RETURN/DAMAGE)
- **Nguyên nhân:** sổ kho có unique index `(reference, product, type)` (`inventory.schema.ts`). POS dùng nguyên `invoiceCode` làm reference cho mọi dòng và mọi đợt hoàn.
- **Ảnh hưởng:** không bán được hóa đơn "1 hộp + 3 cây" cùng sản phẩm. Không hoàn trả được đợt thứ hai cho cùng sản phẩm, dù UI và schema hỗ trợ hoàn nhiều đợt (`PARTIALLY_RETURNED`).
- **Xử lý:**
  - Thêm `PosLedgerReferenceAllocator` (`pos-ledger-reference.ts`). Dòng đầu giữ nguyên `invoiceCode` nên tương thích ngược; dòng lặp thêm `-L2`, `-L3`.
  - Mỗi đợt hoàn có namespace `invoiceCode-RF-<ts>-<n>`.
  - Không đổi dữ liệu cũ, không cần migration.
- **Test:** `pos-ledger-reference.spec.ts` (5 test); `pos.service.spec.ts` có test "DI-03" mô phỏng 2 đợt hoàn đa đơn vị.
- **Còn thiếu:** test với unique index thật trên MongoDB (**BLOCKED** local; cần chạy trên CI replica set).

### DI-01: Định nghĩa doanh thu không thống nhất giữa các báo cáo · High · ✅ (các điểm chính)
- **File:** `backend/src/modules/reports/reports.service.ts` (`getDashboard`, `getRevenue`, `aggregateOnlineRevenue`, `getSummary`), `orders/orders.service.ts` (`getRealizedRevenueMatch`)
- **Đã xác minh:**
  - Doanh thu online = `order.total`, **gồm phí ship** (`checkout.service.ts`: `subtotal + shippingFee - discount - loyaltyDiscount`).
  - `getRevenue` gán `refund: 0` cho online, nên **hoàn tiền một phần của đơn online không bị trừ** (trường `totalRefundedAmount` có tồn tại).
  - POS trừ tiền hoàn vào **ngày tạo đơn**.
- **🔎 Thêm:**
  - `getSummary` cộng cả POS vào `todayRevenue`, nhưng `growthRate`/`aov` chỉ tính online.
  - `totalOrders` online gồm cả đơn hủy.
  - Giá vốn online không trừ hàng trả.
- **Ảnh hưởng:** cùng câu hỏi "doanh thu tháng này" cho ra số khác nhau tùy màn hình. AI không thể trả lời đáng tin nếu chưa chuẩn hóa.
- **Xử lý đề xuất:** một `RevenueDefinitionService` dùng chung, có các chỉ tiêu tách bạch: giá trị đơn, doanh thu ghi nhận, doanh thu thuần, phí ship, tiền hoàn theo ngày hoàn, giá vốn trừ hàng trả. **Cần chủ cửa hàng chốt định nghĩa** trước khi đổi số trên báo cáo đang dùng.
- **Cập nhật 15/12/2026, phiên 2 (TESTED, unit):** chủ cửa hàng chốt Q1. Đã thêm `RevenueMetricsService` (`reports/revenue/`), dùng chung cho dashboard, `getRevenue`, `getSummary` và công cụ AI `get_revenue_summary`:
  - Phí ship tính hay không theo cấu hình admin `revenueIncludesShipping` (mặc định có), lưu trong collection `reportsettings` kèm lịch sử ai đổi, lúc nào.
  - Online ghi nhận theo `revenueRecognizedAt`. Đơn đã ghi nhận rồi hủy/trả **không bị xóa khỏi ngày cũ**; tiền hoàn trừ vào `refundHistory.refundedAt`.
  - POS trừ từng lượt hoàn vào ngày hoàn; giá vốn chỉ giảm với hàng trả còn tốt (GOOD).
  - **Thay đổi số liệu so với trước:** đơn hủy sau khi đã thanh toán giờ hiện ở ngày bán và bị trừ ở ngày hoàn (trước đây biến mất khỏi ngày bán). Số đơn (`count`) gồm cả đơn sau đó bị hoàn.
  - **DI-01b (17/12):** tỷ lệ tăng trưởng (`ReportsService.getGrowth`) và doanh thu theo danh mục dùng `RevenueMetricsService`. Danh mục chỉ tính tiền hàng (không phí ship), hoàn trừ vào ngày hoàn; `OrdersService.getGrowthStats` cũ (chỉ online) đánh dấu deprecated. Đơn đã thanh toán rồi hủy nhưng chưa hoàn tiền vẫn tính doanh thu đến khi hoàn.

### DI-07: Đối soát tài chính ghi đè dòng tiền bán hàng bằng toàn bộ sổ quỹ · High · ✅
- **File:** `reports.service.ts`, `getFinancialReconciliation()` (khối `cashbookDaily`)
- Ngày nào có phiếu sổ quỹ thì `salesCashInflow` bị thay bằng **tổng mọi phiếu thu** (kể cả góp vốn), và `refundCashOutflow` bằng **tổng mọi phiếu chi** (lương, trả NCC...).
- **Ảnh hưởng:** báo cáo đối soát sai khi có chi phí khác. **Đã loại khỏi bộ công cụ AI.**

### DI-04: Tồn kho theo kho (WarehouseStock) không phản ánh thực tế · Critical (khi bật đa kho) · ✅ phần "ai ghi"
- Chỉ `warehouses.service.ts` ghi `WarehouseStock` (chuyển kho). Bán hàng, nhập hàng, kiểm kê, trả hàng chỉ ghi tồn tổng.
- **🔎** `receiveTransfer` ghi DAMAGE cho hao hụt nhưng không trừ tồn tổng.
- **Phụ thuộc:** quyết định kinh doanh còn mở (TASK-016: có dùng nhiều kho không?). Nếu chỉ một kho thì nên giữ `SINGLE_WAREHOUSE_MODE` và ẩn tồn theo kho.
- **Bản đồ tương thích (nghiên cứu chỉ đọc 21/12, phiên chính đã xác minh các điểm chính):**
  - Cờ `SINGLE_WAREHOUSE_MODE` chỉ chặn tạo kho và tạo phiếu chuyển; không luồng tồn nào đọc cờ. **Trước 21/12, thiếu biến môi trường = đa kho** (`.env` local không đặt), nay mặc định một kho.
  - `WarehouseStock` (unique `{warehouse, product}`) chưa bao giờ được backfill. Kho mặc định (`isDefault`) được tự tạo, nhưng không có dòng tồn nào, nên xuất chuyển kho từ kho tổng sẽ thất bại.
  - Các luồng chỉ đổi tồn tổng (qua `ProductsService.deductStock`/`updateStock`/`setStock`), không đổi `WarehouseStock` và không có trường kho trên chứng từ hay DTO:
    - POS: bán, trả.
    - Online: checkout, hủy/hoàn (cả GHN webhook và cron).
    - Kênh sàn: tạo/hủy (CHN-STK-01 đã thêm trừ/hoàn tồn tổng).
    - Nhập hàng, trả NCC, duyệt kiểm kê, nhập/xuất tay, tồn đầu kỳ.
  - Chuyển kho (xuất/nhận/hủy) chỉ đổi `WarehouseStock` và ghi sổ kho có `stockBefore/After` là số dư theo kho. `reserveStock`/`releaseStock` không có nơi gọi.
  - Đã sửa 21/12 (UNIT TESTED):
    - Báo cáo nhập-xuất-tồn và `reconcileStockWithLedger` dùng chung bộ lọc `inventory-ledger.util.ts`: loại TRANSFER_*, `-VAR` và `TRF-…-CANCEL`. Trước đây đối soát sổ kho cộng cả dòng chuyển kho nên báo lệch giả.
    - Mặc định một kho.
  - **Việc tối thiểu trước khi bật đa kho (DI-04):**
    1. Helper cập nhật `WarehouseStock` cùng session cạnh mọi lệnh đổi tồn tổng (mặc định kho `isDefault`).
    2. Backfill tồn hiện tại vào kho mặc định (S3, cần duyệt).
    3. Thêm trường kho cho POS (theo ca/quầy), Order, GoodsReceipt, PurchaseReturn, StockAudit, DTO nhập/xuất tay.
    4. Đối soát Σ `WarehouseStock` = tồn tổng theo sản phẩm.
    5. Quyết định hao hụt vận chuyển có trừ tồn tổng không.
  - **🔑 Câu hỏi nghiệp vụ:**
    - POS bán từ kho nào (cửa hàng / mặc định / theo quầy)?
    - Đơn online/sàn xuất từ một kho hay định tuyến?
    - Trả hàng và nhập hàng vào kho nào?
    - Kiểm kê theo từng kho hay toàn bộ?
    - Hàng hỏng có kho cách ly riêng không?
    - Hao hụt vận chuyển có giảm tồn tổng không?

### DI-05: Đề xuất nhập hàng chỉ tính tốc độ bán POS · High · ✅ (đã sửa 21/12, unit)
- `getReorderSuggestions()` chỉ đọc `posOrderModel`, bỏ qua đơn Web/Mobile. Thời gian giao gắn cứng 3 ngày; không có tồn an toàn; chưa dùng số liệu 7 và 90 ngày.
- **Đã sửa 21/12/2026 (TESTED unit):** thêm đơn online đã ghi nhận (điều kiện DI-01), số lượng POS quy về đơn vị cơ bản. Lead time 3 ngày và tồn an toàn vẫn còn (PROC-01, INV-FC-01).

### DI-06: Hàng đang về theo PO bị tính thiếu sau khi nhận một phần · High · ✅ (xác minh và sửa 21/12, unit)
- `(orderedQuantity − receivedQuantity) × ratio`, trong khi `receivedQuantity` được lưu theo đơn vị cơ bản (`goods-receipts.service.ts`).

### DI-08: Biên bản chốt ca POS lưu tiền hoàn bằng 0 · Medium · ✅ (đã sửa 17/12, unit)
- `closeShift()` đọc `sessionReport.cashRefunded`/`transferRefunded`, nhưng `getSessionReport()` không trả hai trường này. Còn `cashSales` được lưu sau khi đã trừ hoàn. `expectedCash` vẫn đúng; chỉ dữ liệu phân tích trên biên bản bị sai.
- **Bổ sung khi sửa (17/12/2026):** `expectedCash` cũng lệch khi hoàn đơn **bán nợ**: phần trừ nợ không chi tiền và phần chi từ két đều bị tính là "chuyển khoản". Đã sửa cho lần hoàn mới (TESTED unit); bản ghi cũ không đủ dữ liệu để tách.

### DI-11: Đảo phiếu thu/chi không khôi phục công nợ · High · ✅ (không thấy code xử lý)
- `finance.service.ts` `reverseEntry()` không đụng tới `SupplierPayable`/`CustomerReceivable`. Đảo một phiếu trả NCC thì công nợ vẫn ghi là đã trả.
- **Đã sửa 17/12/2026 (TESTED unit):** `reverseEntry` tìm công nợ qua `paymentHistory.cashEntry`/`collectionHistory.cashEntry`, khôi phục trong cùng transaction, đánh dấu bản ghi lịch sử, cộng lại `currentExposure`. Dữ liệu đã đảo trước ngày sửa chưa được khôi phục (DI-11-DATA).

### DI-09, DI-10, DI-12 · Medium · 🔎
- **DI-09:** nhập hàng/trả NCC trùng sản phẩm hai dòng bị bỏ qua hoặc 409; `lineTotal` tính cả hàng bị từ chối.
- **DI-10:** duyệt kiểm kê so với tồn đã chụp lúc tạo phiếu, nên có bán hàng là chặn.
- **DI-12:** tiền lưu dạng `Number` (double); `netUnitPrice` POS không làm tròn; chưa có `roundVnd()` dùng chung; một số múi giờ dùng `setHours`/`new Date(y,m,d)` theo giờ server.

### SEC-HIST-01: Thông tin xác thực thật từng bị commit · High · 🔎 (đã có ghi nhận SEC-003)
- Commit `0fd5bc4`, `bd09e67`: MongoDB Atlas URI có mật khẩu, Gemini API key, project number (các file scratch đã xóa ở HEAD nhưng còn trong lịch sử).
- **Không hiển thị giá trị.** Chủ dự án cần xác nhận đã **thu hồi/đổi** mật khẩu Atlas và key Google. AI không thể tự kiểm tra việc này.

### SEC-02: Route không gắn guard thì mặc định public · Medium · 🔎
- Không có guard xác thực toàn cục, cũng không có decorator `@Public`. `route-coverage.spec.ts` chỉ bắt route có guard mà thiếu `@Permissions`.
- **Đề xuất:** bổ sung test liệt kê mọi route không guard và so với danh sách public được duyệt.
- **Đã làm 17/12/2026:** test allowlist (55 route public). Phát hiện webhook kênh bán chấp nhận request không chữ ký/chuỗi sandbox và secret mặc định viết cứng → có thể tạo đơn sàn giả. Đã sửa fail-closed.

### UX-01: Một số màn admin thiếu trạng thái loading/empty · Low · 🔎
- `OptimizationCenter.vue`, `SalesChannels.vue`. Màu thương hiệu gắn cứng `#dc2626` thay vì dùng token.

## 4. Giới hạn của audit này
- Chưa audit sâu: marketing, recommendations, sales-channels (TikTok), SEO, reviews, notifications, data-exchange, mobile UI hiệu năng.
- Chưa chạy e2e/Playwright/Flutter trong phiên này.
- Chưa nghiên cứu tài liệu sản phẩm bên ngoài (Shopify, Odoo, MISA...). Mục 5 của master plan được giữ ở trạng thái NOT STARTED; không có nguồn nào được trích dẫn khi chưa đọc.
