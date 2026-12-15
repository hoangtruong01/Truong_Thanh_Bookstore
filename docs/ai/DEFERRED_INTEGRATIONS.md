# DEFERRED_INTEGRATIONS — Tích hợp bên ngoài tạm hoãn

> Cập nhật: 2026-12-15. Các tích hợp dưới đây **không chặn** việc phát triển AI, kho, nguồn mua, tài chính nội bộ.
> Quy tắc: giữ nguyên tích hợp đang có; không giả lập thanh toán thành công trên production; không tạo mã vận đơn giả hay trạng thái giao hàng không có căn cứ.

| Nhóm | Hạng mục | Hiện trạng trong code | Điều kiện mở lại | Task liên quan |
|---|---|---|---|---|
| Thanh toán | VNPay, MoMo | Đã có module `payments` với verify chữ ký, chống replay, đối soát callback trễ (theo `PENDING_TASKS.md` BE-01/02); chưa xác thực sandbox | Merchant key sandbox | PAY-01 |
| Thanh toán | ZaloPay, PayOS, Stripe, API ngân hàng | Chưa có | Hợp đồng + tài khoản | — |
| Vận chuyển | GHN | Có guard khóa sửa thủ công khi có vận đơn (SHIP-01); chưa chạy sandbox | Token GHN sandbox | SHIPPING-01 |
| Vận chuyển | GHTK, Viettel Post, J&T, VNPost | Chưa có | Tài khoản đối tác | — |
| Sàn TMĐT | TikTok Shop | Có model kênh, SKU mapping, webhook inbox, đối soát settlement (commit `a6a59ad`); chưa có quyền API thật | App được duyệt + credentials | — |
| Hóa đơn điện tử | Nhà cung cấp HĐĐT | Chưa có | Chọn nhà cung cấp + chế độ kế toán | ACC-01 |
| Mobile | Ký số app, push notification thật | Chưa có | Chứng chỉ Apple/Google, cấu hình FCM/APNs | MOBILE-01, MOBILE-02 |
| AI | Gemini API key production | Code sẵn sàng (`GEMINI_API_KEY`, `AI_GEMINI_MODEL`); thiếu key thì AI trả 503 rõ ràng, landing page dùng template | Chủ dự án cấp key **mới** (key cũ từng lộ trong git, xem SEC-HIST-01) và chấp nhận chi phí | AI-01 |
| AI | OpenAI / Claude / Local LLM | Chỉ có interface `AiProvider` | Có nhu cầu thực tế + ngân sách | — |

**Blocker cần chủ dự án:** chưa có key nào được yêu cầu ở giai đoạn này. Khi cần, chỉ đặt key ở biến môi trường phía server (Render), **không** đặt vào frontend/mobile/`VITE_*`.
