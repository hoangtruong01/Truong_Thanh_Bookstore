# AI_MASTER_PLAN — Trường Thành AI-Powered Retail ERP

> Kế hoạch tổng thể, bám theo hiện trạng code đã audit. Cập nhật: 2026-12-15.
> Hiện trạng chi tiết: `AI_CURRENT_STATE_AUDIT.md` · Việc cụ thể: `AI_TECHNICAL_BACKLOG.md` · Tiến độ: `AI_PROGRESS_TRACKER.md`.

## 1. Mục tiêu

Biến Trường Thành Bookstore từ website + POS thành nền tảng quản trị bán lẻ cho nhà sách và văn phòng phẩm, trong đó AI là năng lực cốt lõi.

Thành công được đo bằng việc chủ cửa hàng **ra quyết định đúng hơn và nhanh hơn**: biết lãi lỗ thật, nhập hàng đúng lúc, giảm vốn chôn trong kho. Số lượng tính năng không phải thước đo.

## 2. Nguyên tắc thiết kế (rút gọn từ yêu cầu dự án)

1. **Dữ liệu đúng trước, AI sau.** Không mở công cụ AI cho một chỉ tiêu khi định nghĩa chỉ tiêu đó còn mâu thuẫn. Nếu buộc phải mở, công cụ phải công bố giới hạn.
2. **Backend tính, LLM diễn giải.** Thứ tự ưu tiên giải pháp: business logic → rule engine → thống kê/ML (khi có dữ liệu và backtest) → embedding (tìm kiếm) → parser/OCR (chứng từ) → LLM (hiểu ngôn ngữ, giải thích).
3. **Một orchestrator, nhiều công cụ.** Không tạo nhiều "AI agent" độc lập. Thêm năng lực bằng cách đăng ký `BusinessTool`.
4. **Quyền AI = quyền người dùng.** Đi từ đọc → đề xuất → nháp → hành động có phê duyệt. Không bỏ qua cấp độ nào.
5. **Kế thừa, không viết lại.** Tái sử dụng service, schema, guard hiện có; giữ tương thích ngược.

## 3. Cấp độ AI Agent và điều kiện lên cấp

| Cấp | Nội dung | Điều kiện để mở | Hiện tại |
|---|---|---|---|
| L1 Read-only | Hỏi đáp số liệu có nguồn | Gateway + công cụ chỉ đọc + grounding | **Đang có (backend)** |
| L2 Phân tích & đề xuất | So sánh kỳ, phát hiện bất thường, gợi ý việc | L1 + chuẩn hóa chỉ tiêu (DI-01) + bộ eval | Chưa |
| L3 Tạo nháp | PO nháp, phiếu nhập nháp từ hóa đơn | Audit log nghiệp vụ lưu DB + idempotency + màn duyệt | Chưa |
| L4 Hành động có phê duyệt | Gửi PO sau khi người có quyền duyệt | Approval workflow + kiểm tra dữ liệu mới nhất lúc thực thi | Chưa |
| L5–L6 Tự động theo chính sách / workflow phối hợp | — | Có số liệu vận hành L4 ổn định | Chưa |

## 4. Lộ trình theo dependency đã xác minh

```
P0  Audit ✔ ─► AI Gateway ✔ ─► Copilot read-only ✔(backend) ─► UI Copilot (cần duyệt mockup)
     │
     └► Data integrity: DI-03 ✔ · DI-11 ✔ · DI-01 ✔ ─► DI-07 · SEC-HIST-01🔑 · SEC-02
P1  DI-05/06 ─► lead time NCC (PROC-01) ─► dự báo baseline (INV-FC-01) ─► gợi ý PO nháp (L3)
     Đọc hóa đơn Excel/XML (DOC-AI-01) ─► đối chiếu PO/GR ─► phiếu nhập nháp
     Đặc tả kế toán ACC-01🔑 ─► bút toán tự động từ chứng từ
P2  Tìm kiếm không dấu/ISBN ─► trợ lý mua sắm (công cụ catalog công khai)
     Mobile cho nhân viên · UI/UX admin
P3  Cảnh báo vận hành, workflow có phê duyệt, ML nâng cao
```

🔑 = chờ quyết định kinh doanh, kế toán hoặc pháp lý (xem §6).

## 5. Phạm vi tạm hoãn
Xem `DEFERRED_INTEGRATIONS.md`. Thiếu API vận chuyển hoặc thanh toán không chặn các mục trên.

## 6. Quyết định cần chủ cửa hàng / chủ dự án

| # | Câu hỏi | Ảnh hưởng | Quyết định (15/12/2026) |
|---|---|---|---|
| Q1 | Doanh thu báo cáo có **gồm phí ship** không? Tiền hoàn trừ vào **ngày hoàn** hay ngày bán? | DI-01, DI-07 và mọi câu trả lời doanh thu của AI | ✅ Admin tự bật/tắt "gồm phí ship" (mặc định gồm, có lưu lịch sử thay đổi). Tiền hoàn trừ vào **ngày hoàn**. |
| Q2 | Đã thu hồi mật khẩu Atlas và Gemini key từng lộ trong git chưa? | SEC-HIST-01; điều kiện để cấp key AI mới | ⏳ Key Gemini hiện tại chỉ để test, sau sẽ nâng cấp AI. Chưa xác nhận đã đổi mật khẩu Atlas. |
| Q3 | Giữ hay bỏ đồng hồ đếm ngược khan hiếm và badge "giảm giá duy nhất hôm nay" trên landing page? | MKT-AI-02 | ✅ **Giữ** đồng hồ đếm ngược. |
| Q4 | Cửa hàng có vận hành nhiều kho không? | DI-04 | ✅ Hiện 1 kho, sau mở rộng: chạy `SINGLE_WAREHOUSE_MODE=true`, giữ khả năng bật đa kho. Phải xong DI-04 trước khi tắt chế độ 1 kho. |
| Q5 | Chế độ kế toán áp dụng? | ACC-01 | ⏳ Chưa có |

## 7. Nghiên cứu sản phẩm tham chiếu
**NOT STARTED.** Chưa đọc tài liệu chính thức của Shopify Sidekick, Odoo, ERPNext, MISA AMIS, KiotViet, Sapo, SAP, Dynamics 365, NetSuite, FAHASA, Tiki trong phiên này. Không trích dẫn nguồn nào khi chưa đọc.

Khi nghiên cứu, ghi rõ từng điểm là "đã xác minh từ tài liệu chính thức (kèm link)" hay "đề xuất do nhóm thiết kế".

## 8. Trụ cột Workforce (bổ sung 2026-12-16)

Mở rộng HRM, retail/wholesale KPI, B2B sales, commission, payroll và AI Workforce Intelligence theo yêu cầu chủ dự án. Kế thừa Users/POS/CRM/Pricing/Finance và BusinessToolRegistry; không tạo hệ thống song song.

Thứ tự: tiếp tục P0 data integrity → Employee/Sales Attribution → KPI theo vị trí → Commission → Payroll → Finance/Accounting → Admin (duyệt mockup) → Mobile Business → AI read-only. Không tự quyết định tỷ lệ hoa hồng, lương, thuế/bảo hiểm hoặc quyền lợi nhân viên.

Audit: [WORKFORCE_CURRENT_STATE_AUDIT.md](WORKFORCE_CURRENT_STATE_AUDIT.md). Thiết kế, API, acceptance matrix và các chính sách cần xác nhận: [WORKFORCE_ARCHITECTURE.md](WORKFORCE_ARCHITECTURE.md). Nhóm đầu có Employee cơ bản/attribution backend và sửa DI-07/ownership chốt ca; các engine KPI/commission/payroll **chưa triển khai**. Giữ nguyên danh sách tích hợp tạm hoãn.
