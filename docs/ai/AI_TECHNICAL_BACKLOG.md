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
| DI-01 | Chuẩn hóa định nghĩa doanh thu dùng chung | TESTED (backend, unit) | Đã chốt Q1 | Dashboard, báo cáo doanh thu, summary và AI dùng `RevenueMetricsService`; phí ship theo cấu hình admin (`GET/PATCH /reports/settings`, PATCH chỉ ADMIN); hoàn tiền trừ vào ngày hoàn; giá vốn trừ hàng trả nhập lại kho | Đã có fixture: ship, giảm giá, hoàn một phần, hoàn khác ngày/khác tháng, hủy sau thanh toán, POS đa đơn vị, hàng trả hỏng. **Còn:** UI bật/tắt trong Reports (DI-01-UI, chờ duyệt mockup); integration với Mongo thật; tăng trưởng (`getGrowthStats`) và doanh thu theo danh mục chưa theo định nghĩa mới (DI-01b) |
| DI-01-UI | Công tắc "Doanh thu gồm phí ship" + cột Phí ship/Hoàn tiền trong màn Báo cáo | TESTED (Vitest) | Mockup đã duyệt 15/12/2026 | `RevenueDefinitionCard.vue` (công tắc ADMIN, nhãn chỉ đọc cho STAFF, xác nhận trước khi đổi, lịch sử); Reports.vue thêm cột Phí ship, dòng tổng, dải phân tích, trạng thái tải/trống | 12 test Vitest. **Còn:** xem thử trên trình duyệt với dữ liệu thật |
| DI-01b | Đưa tỷ lệ tăng trưởng doanh thu và doanh thu theo danh mục về cùng định nghĩa DI-01 | NOT STARTED | DI-01 | Tăng trưởng tính từ `RevenueMetricsService`; danh mục công bố rõ cách phân bổ | Unit |
| DI-07 | Sửa đối soát tài chính: chỉ lấy phiếu thu/chi bán hàng và hoàn tiền | NOT STARTED | DI-01 | Lương/góp vốn/trả NCC không còn bị tính vào dòng tiền bán hàng | Fixture có phiếu lương + phiếu bán |
| DI-11 | Đảo phiếu thu/chi phải khôi phục công nợ NCC/khách | NOT STARTED | — | Đảo phiếu trả NCC thì công nợ quay về chưa trả, trong cùng transaction, idempotent | Unit + integration |
| SEC-HIST-01 🔑 | Xác nhận đã thu hồi Atlas password + Gemini key từng bị commit | BLOCKED | Chủ dự án (quyền Atlas/Google Cloud) | Chủ dự án xác nhận bằng văn bản | — |
| SEC-02 | Test liệt kê route không guard, so với allowlist public | NOT STARTED | — | CI fail khi có route mới không guard và chưa vào allowlist | Mở rộng `route-coverage.spec.ts` |

## P1 — Trí tuệ kinh doanh cốt lõi

| ID | Việc | Trạng thái | Dependency | Ghi chú |
|---|---|---|---|---|
| DI-05 | Tốc độ bán trong đề xuất nhập: cộng đơn online đã ghi nhận, dùng `baseQuantity` | NOT STARTED | DI-01 ✔ (định nghĩa đơn hợp lệ) | Tiền đề cho dự báo |
| DI-04 | Đồng bộ `WarehouseStock` với mọi luồng bán/nhập/trả/kiểm kê | NOT STARTED | Quyết định Q4 | **Điều kiện bắt buộc trước khi tắt `SINGLE_WAREHOUSE_MODE`.** Hiện chạy 1 kho nên chưa gây sai số |
| DI-06 | Sửa tính hàng đang về theo PO (đơn vị cơ bản) | NOT STARTED | — | 🔎 cần xác minh lại trước khi sửa |
| INV-FC-01 | Baseline dự báo: trung bình động có trọng số mùa vụ, tồn an toàn, ROP từ lead time thật | NOT STARTED | DI-05, DI-06, lead time thật từ PO/GR | Không dùng LLM để dự báo; cần backtest |
| PROC-01 | Lead time và tỷ lệ giao đúng hạn của NCC từ PO ↔ GR thực tế | NOT STARTED | — | Thay hằng số 3 ngày |
| PROC-02 | Lịch sử giá nhập: báo giá ↔ PO ↔ thực nhập, cảnh báo biến động | NOT STARTED | PROC-01 | Có module Supplier Quotations (PUR-02) |
| DOC-AI-01 | Đọc hóa đơn nhập Excel/XML → phiếu nhập nháp + màn đối chiếu | NOT STARTED | Mẫu file thật từ NCC 🔑 | Ưu tiên parser trước OCR/LLM |
| ACC-01 🔑 | Đặc tả kế toán (CoA, bút toán, kỳ) | BLOCKED (đang khảo sát) | Chế độ kế toán áp dụng (TT133/TT200?) | Theo `docs/ACCOUNTING_TAX_REQUIREMENTS.md` |
| DI-12 | `roundVnd()` dùng chung, `@IsInt` cho mọi số tiền, sửa múi giờ `setHours` | NOT STARTED | — | Thay đổi rộng, cần chia nhỏ |
| DI-08 | Biên bản chốt ca lưu đúng `cashRefunded/transferRefunded` | NOT STARTED | — | `getSessionReport` trả thêm hai trường |
| AI-TOOL-02 | Công cụ AI: công nợ quá hạn (aging), tồn lâu/chậm bán | NOT STARTED | DI-11 (công nợ đúng) | Quyền MANAGE_FINANCE / MANAGE_INVENTORY |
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
