# AI_ARCHITECTURE — Trường Thành AI Engine

> Phản ánh code thực tế tại `backend/src/modules/ai/` (cập nhật 2026-12-15).
> Phần "Dự kiến" là thiết kế, **chưa có code**.

## 1. Nguyên tắc

1. **Một cổng duy nhất.** Mọi lời gọi LLM đi qua `AiGatewayService`. Module nghiệp vụ không gọi provider trực tiếp.
2. **Backend tính, LLM diễn giải.** Số liệu, tổng, tỷ lệ do service backend tính. LLM chỉ chọn công cụ và viết lời giải thích.
3. **AI chỉ dùng công cụ đã đăng ký.** Không có quyền truy cập DB, lệnh hệ thống hay API tùy ý.
4. **Quyền của AI = quyền của người hỏi.** Công cụ được lọc và kiểm tra lại theo cùng quy tắc với `PermissionsGuard`.
5. **Chỉ đọc ở giai đoạn này.** Registry từ chối đăng ký công cụ không có `readOnly: true`.
6. **Lỗi AI không làm gián đoạn bán hàng.** AI là module độc lập; Landing Page tự rơi về template khi AI lỗi.

## 2. Thành phần đã có

```
backend/src/modules/ai/
├── ai.module.ts                  # export AiGatewayService cho module khác
├── ai.controller.ts              # /api/ai/* (JWT + PermissionsGuard + VIEW_REPORTS)
├── ai-gateway.service.ts         # kill switch, hạn mức, timeout, usage log
├── providers/
│   ├── ai-provider.interface.ts  # hợp đồng trung lập provider (message/parts/tools/usage)
│   └── gemini.provider.ts        # adapter Gemini REST v1beta (generateContent)
├── schemas/ai-usage-log.schema.ts# metadata sử dụng, KHÔNG lưu nội dung, TTL ~400 ngày
├── tools/
│   ├── business-tool.interface.ts# BusinessTool, BusinessToolResult (nguồn/kỳ/định nghĩa/giới hạn)
│   ├── business-tool.registry.ts # đăng ký, lọc theo quyền, validate tham số LLM
│   └── report-tools.ts           # 6 công cụ chỉ đọc bọc ReportsService
├── copilot/
│   ├── copilot.service.ts        # vòng function-calling có giới hạn
│   └── grounding.ts              # đối chiếu số trong câu trả lời với dữ liệu công cụ
└── dto/copilot.dto.ts
```

### 2.1 API

| Method | Path | Mô tả | Giới hạn |
|---|---|---|---|
| GET | `/api/ai/status` | Bật/tắt, đã cấu hình chưa, provider, model, hạn mức (không trả key) | global 100/phút |
| GET | `/api/ai/usage?days=7` | Lượt gọi/token/độ trễ theo tính năng và trạng thái | — |
| GET | `/api/ai/copilot/tools` | Công cụ người dùng hiện tại được phép dùng | — |
| POST | `/api/ai/copilot/tools/:name/run` | Chạy trực tiếp một công cụ, **không qua LLM** (dùng được khi chưa có API key) | 30/phút |
| POST | `/api/ai/copilot/ask` | `{ question }` → `{ answer, sources[], toolErrors[], grounding, model, usage }` | 10/phút + hạn mức ngày |

Tất cả yêu cầu đăng nhập và quyền `VIEW_REPORTS` (ADMIN/SUPER_ADMIN luôn qua). Không thêm permission mới.

### 2.2 Luồng Copilot

```
Câu hỏi ──► CopilotService.ask
              │ 1. registry.declarationsFor(user)  (rỗng → 403, chưa tốn token)
              │ 2. gateway.assertCanStart           (AI tắt → 503, quá hạn mức → 429)
              ▼
         ┌── vòng ≤ 4 lần gọi model, ≤ 6 lần gọi công cụ ──┐
         │ gateway.generate(system, messages, tools)       │
         │   ├─ không có functionCall → câu trả lời        │
         │   └─ có functionCall → registry.execute(        │
         │        name, args (validate), user (check quyền))│
         │        → functionResponse (data|error)          │
         └─────────────────────────────────────────────────┘
              ▼
   checkGrounding(answer, sources.data) → danh sách số chưa đối chiếu được
```

Vòng cuối hoặc khi hết lượt công cụ: không gửi `tools`, buộc model trả lời bằng chữ.

### 2.3 Công cụ hiện có (đều chỉ đọc)

| Tên | Nguồn | Quyền STAFF cần (≥1) | Giới hạn được công bố |
|---|---|---|---|
| `get_revenue_summary` | `ReportsService.getRevenue` → `RevenueMetricsService` | VIEW_REPORTS | Định nghĩa DI-01; trả kèm `revenueIncludesShipping` theo cấu hình admin; hoàn tiền theo ngày hoàn |
| `get_category_revenue` | `getCategoryRevenue` | VIEW_REPORTS | có thể lệch tổng với revenue summary |
| `get_product_profitability` | `getInventoryLedgerAndProfit` | VIEW_REPORTS | DI-02; chỉ xếp hạng 100 SP đầu |
| `get_reorder_suggestions` | `getReorderSuggestions` | VIEW_REPORTS, MANAGE_INVENTORY | DI-05 ✔, DI-06 ✔, PROC-01 ✔ (unit 21/12): lead time đo được hoặc DEFAULT có gắn nhãn; chưa dùng cho suggestedQty |
| `get_low_stock_products` | `getLowStockProducts` | VIEW_REPORTS, MANAGE_INVENTORY | tồn tổng, chưa theo kho |
| `get_order_status_breakdown` | `getOrderStatusStats` | VIEW_REPORTS, MANAGE_ORDERS | chỉ online, toàn thời gian |
| `get_overdue_receivables` | `CustomerCreditService.getAgingReport` (gom theo khách ở backend) | MANAGE_FINANCE, VIEW_REPORTS | AI-TOOL-02; không trả SĐT/email; ngày quá hạn tính 24h UTC; khoản phải thu cũ còn chờ DI-11-DATA |
| `get_slow_moving_stock` | `ReportsService.getSlowMovingStock` | VIEW_REPORTS, MANAGE_INVENTORY | AI-TOOL-02; bán theo DI-05, cửa sổ 90 ngày, ngưỡng 7–90 ngày (mặc định 60, không phải chính sách); tồn hiện tại, chưa tính tuổi lô |

`getFinancialReconciliation` **cố ý không được đưa vào** vì lỗi DI-07.

**Thêm công cụ mới:** tạo `BusinessTool` (khai báo JSON-schema tham số, `requiredPermissions`, `readOnly: true`, `execute` trả `BusinessToolResult` có `source/period/definitions/limitations`). Đăng ký trong `onModuleInit` của một provider thuộc `AiModule`, rồi viết test quyền và test định nghĩa.

## 3. Chiến lược provider

| Mục | Hiện trạng |
|---|---|
| Provider đang dùng | Gemini (`GEMINI_API_KEY` phía server) |
| Model | `AI_GEMINI_MODEL`; để trống thì dùng `gemini-2.5-flash-lite` |
| Căn cứ chọn model mặc định | [Trang deprecations Gemini API](https://ai.google.dev/gemini-api/docs/deprecations), tra cứu 12/2026: dòng 1.5 đã tắt (29/09/2025); `gemini-2.5-flash` đã có lịch tắt; `gemini-2.5-flash-lite` **chưa** bị deprecate. **Phải tra lại trước khi đổi.** |
| Thêm provider (OpenAI/Claude/Local) | Viết class implement `AiProvider`, đổi binding `AI_PROVIDER` trong `ai.module.ts`. **Dự kiến:** router chọn provider theo tính năng và fallback; chưa cần khi mới có một provider. |
| Bảo vệ key | Chỉ đọc từ env phía server; gửi qua header `x-goog-api-key`, không đặt trong URL; lỗi được chuẩn hóa, không chứa key; `/ai/status` không trả key. **Không** dùng biến `VITE_*`. |

## 4. Kiểm soát chi phí và an toàn

| Kiểm soát | Cách làm | Cấu hình |
|---|---|---|
| Kill switch | `AI_ENABLED=false` → 503, ghi REJECTED | `AI_ENABLED` |
| Hạn mức người dùng | Đếm lượt gọi SUCCESS từ 0h giờ VN | `AI_DAILY_REQUEST_LIMIT_PER_USER` (mặc định 100) |
| Ngân sách token hệ thống | Tổng input+output token từ 0h | `AI_DAILY_TOKEN_BUDGET` (mặc định 2.000.000) |
| Rate limit HTTP | `@Throttle` 10/phút (ask), 30/phút (run tool) | code |
| Timeout | ≤ 60s mỗi lần gọi model | code |
| Vòng lặp agent | ≤ 4 lần gọi model, ≤ 6 lần gọi công cụ mỗi câu hỏi | code |
| Tham số LLM | Bỏ trường lạ, kiểm tra kiểu/enum/độ dài, chặn object (`$gt`...) | `BusinessToolRegistry.validateArgs` |
| Prompt injection | System prompt coi dữ liệu công cụ là DỮ LIỆU; kể cả khi model bị dụ, registry vẫn kiểm quyền | test trong `copilot.service.spec.ts` |
| Hallucination số liệu | `grounding.unverified` liệt kê số ≥ 1.000 không có trong dữ liệu công cụ | giới hạn: chưa xét % nhỏ, ngày tháng, chênh lệch tự tính |
| Tối thiểu dữ liệu | Công cụ chỉ trả trường cần thiết, cắt số dòng; không trả PII khách hàng | — |
| Usage/audit log | collection `aiusagelogs`: feature, user, provider, aiModel, status, errorCode, token, độ trễ, tên công cụ. **Không lưu nội dung.** | TTL 400 ngày |

**Lưu ý chi phí:** hạn mức người dùng chỉ được kiểm tra lúc bắt đầu một câu hỏi; một câu hỏi có thể tốn tới 4 lần gọi model. Ngân sách token là chặn mềm, nên có thể vượt nhẹ trong lượt cuối.

## 5. Dự kiến (chưa có code)
- UI Copilot trong Admin (cần duyệt mockup trước khi làm, theo AGENTS.md).
- Chuẩn hóa chỉ tiêu (DI-01), rồi mới mở thêm công cụ tài chính (công nợ quá hạn, sổ quỹ).
- Lưu lịch sử hội thoại có retention, feedback 👍/👎, bộ eval câu hỏi chuẩn (xem backlog AI-EVAL-01).
- Streaming, cache câu trả lời, router nhiều provider: chỉ làm khi có số liệu sử dụng chứng minh cần.
