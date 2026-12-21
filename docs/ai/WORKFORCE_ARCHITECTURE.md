# Workforce — thiết kế theo nhóm nghiệm thu

Trạng thái: **IN PROGRESS**. Hồ sơ nhân viên cơ bản và attribution backend đã có code; các engine còn lại ở mức **DESIGNED**. Kế thừa Master Plan và Modular Monolith; không thay POS, Finance, Users, CRM, Pricing hoặc AI Engine.

## API nền tảng đã triển khai (chưa nghiệm thu production)

Tất cả dưới `/api/workforce`, JWT + RolesGuard. Chỉ ADMIN/SUPER_ADMIN được quản lý; riêng `employees/me` cho STAFF và luôn lấy User từ JWT. Chưa cấp quyền HR theo chi nhánh cho STAFF; `storeCodes` chỉ là nhãn tổ chức, không phải quyền truy cập hoặc Warehouse IDs.

| API | Hành vi |
|---|---|
| `POST /employees` | User nội bộ đang hoạt động + employeeCode duy nhất; department/position/storeCodes/status/joinedOn/endedOn/reason; không salary/contract |
| `GET /employees`, `GET /employees/:id` | Danh sách phân trang (tối đa 100), chi tiết; User chỉ populate fullName/email/status |
| `GET /employees/me` | Hồ sơ cá nhân, không nhận employeeId từ client |
| `PUT /employees/:id` | Thay toàn bộ thông tin hồ sơ được whitelist, expectedRevision + reason; không đổi userId |
| `GET /employees/:id/history` | Audit phân trang, append-only |
| `GET /attributions/:sourceType/:sourceId` | POS/ONLINE; đối chiếu đơn thật; trả source.cashierUserId riêng, record và unallocatedBps |
| `PUT /attributions/:sourceType/:sourceId` | Lưu DRAFT với allocations `{employeeId, shareBps}`, accountManagerId tùy chọn, reason, expectedRevision (0 để tạo) |
| `POST /attributions/:sourceType/:sourceId/approve` | Quản trị xác nhận policyReference đã được chủ cửa hàng duyệt, reason và expectedRevision. Không phải engine quản lý chính sách; không có tỷ lệ mặc định |
| `GET /attribution-history/:id` | Lịch sử theo ID record attribution, chỉ quản trị |
| `POST /attendance/me/clock-in`, `POST /attendance/me/clock-out`, `GET /attendance/me` | STAFF/ADMIN/SUPER_ADMIN; nhân viên lấy từ JWT, giờ server, `workDate` = ngày VN của giờ vào; ra quá 24h → nhập tay |
| `GET /attendance`, `POST /attendance`, `POST /attendance/:id/review`, `GET /attendance/:id/history` | Quản trị: danh sách (≤93 ngày), nhập tay có lý do (chặn trùng giờ, không ở tương lai, trong thời gian làm việc), duyệt/từ chối với expectedRevision; cấm tự duyệt (SUPER_ADMIN được miễn cho cửa hàng một chủ) |

Draft không tính là doanh số đã phân bổ. Sửa approved tạo draft cần duyệt lại, audit giữ snapshot trước/sau. `lockedAt` dành cho kỳ đóng trong tương lai, không cho client ghi; record có khóa bị từ chối sửa. Chưa có engine đóng kỳ hoặc tính tiền dựa trên attribution.
Employee phải nằm trong khoảng joinedOn/endedOn ở ngày tạo đơn (giờ Việt Nam); không kiểm trạng thái hiện tại để loại oan nhân viên đã nghỉ khỏi lịch sử bán. Phân bổ 0 người được phép để ghi nhận hủy phân bổ có lịch sử; không quá 20 người hoặc 100%.
Collections mới `employees`, `salesattributions`, `workforceaudits`; unique indexes cho user/code, source order, entity revision. Mọi ghi dữ liệu đi cùng audit trong transaction; không fallback khi replica set lỗi. Chưa tạo dữ liệu hay chạy migration trên DB.
Rollback trước khi vận hành: bỏ module khỏi AppModule và hoàn nguyên code, giữ collections; sau khi có dữ liệu phải giữ audit và lập kế hoạch tương thích, không drop collection.

## Dependency và ranh giới

Data integrity (DI-01b/02/07/08/11) → Employee identity + Sales Attribution → KPI retail/wholesale → Commission → Payroll → Finance/Accounting → Admin → Mobile Business → AI Workforce.
Có thể phát triển hồ sơ nhân viên độc lập; chưa kích hoạt tính thưởng/lương khi nguồn tiền, giá vốn, chính sách hoặc quyền chưa được nghiệm thu.

| Thành phần dự kiến | Trách nhiệm / tái sử dụng |
|---|---|
| Employee | Hồ sơ riêng, unique userId + employeeCode, department, position, store assignments, status, hiệu lực vào/nghỉ. Contract/compensation tách collection và quyền, không populate vào API User. |
| Work time | Lịch làm, chấm công, nghỉ, overtime có người duyệt; giữ nguồn và lịch sử điều chỉnh. Thiếu giờ công không coi là 0 hoặc tự suy ra từ ca thu ngân. |
| Sales attribution | Liên kết order/POS order và Employee; phân biệt salesperson, cashier, account manager, creator, approver, collector. Không thay cashier cũ. |
| KPI | Chính sách phiên bản theo vị trí, cá nhân/nhóm/cửa hàng và tuần/tháng/quý; snapshot nguồn, mục tiêu, trọng số, ngưỡng, cap và trạng thái dữ liệu. |
| Commission | Policy version/effective date + accrual ledger + adjustments/reversals; pending → approved → paid. Không đặt tỷ lệ mặc định cho production. |
| Payroll | Kỳ, dòng nguồn, nháp → review → approval → close → posting → payment → payslip. Kỳ đã chốt bất biến; điều chỉnh bằng chứng từ mới. |
| B2B | Mở rộng CRM bằng territory/customer assignment, lead/pipeline, visit/follow-up, quotation. Tái sử dụng Pricing, POS wholesale, credit limits, payment terms và receivables. |
| AI | Thêm BusinessTool vào registry hiện hữu sau khi service nghiệp vụ đã kiểm chứng. Chỉ giải thích/phân tích, không tính hoặc sửa lương/KPI/hoa hồng, không xử phạt/sa thải. |

## Sales Attribution

- Dùng phần trăm nguyên basis points (10.000 = 100%), mỗi employee xuất hiện một lần; tổng không vượt 10.000. Phần còn lại UNALLOCATED. Cấm số âm/NaN, employee không tồn tại hoặc không thuộc phạm vi.
- Chỉ tạo phân bổ khi có căn cứ và chính sách được duyệt. Đơn online tự phát sinh hoặc lịch sử không có chứng cứ không được tự gán cashier/creator làm salesperson.
- Mỗi thay đổi có actor, reason, previous/new snapshot, policyVersion, timestamp và revision. Compare-and-set revision chống mất cập nhật; audit và update cùng transaction. Sửa sau chốt kỳ tạo adjustment, không thay snapshot kỳ đã chốt.
- Số tiền phân bổ tính từ nguồn backend, làm tròn VND bằng quy tắc được chốt; phần dư phải được phân bổ xác định, tổng không vượt số nguồn. Không dùng client totals.

## KPI và Commission

Retail: net revenue, gross profit/margin, order count, AOV, base units, sales/approved working hour, service quality, returns, compliance.
Wholesale: net revenue + profit/margin, qualified new/active/repeat/retained customers, collections/overdue debt, completed visits, order quality, returns, target achievement.
Không dùng chung công thức cho mọi vị trí; không chỉ đánh giá doanh thu.

Thiếu giá vốn, attribution, giờ công hoặc dữ liệu dịch vụ: trả `INSUFFICIENT_DATA` kèm nguyên nhân. Target = 0: `NOT_APPLICABLE` hoặc chính sách đã duyệt, không chia cho 0, không mặc định đạt 100%. Người mới giữa kỳ: prorate theo lịch/giờ được duyệt khi policy yêu cầu.

Commission basis có thể là net revenue, gross profit hoặc eligible collected cash; hỗ trợ product group/customer/tier/KPI/team. Key duy nhất gồm source event + employee + policy version + entry kind. Retry không tạo thêm accrual. Mỗi lượt hoàn/thu tiền có event ID riêng; hoàn khác kỳ tạo reversal/adjustment có liên kết nguồn và chính sách gốc. Không dùng tổng paidAmount hiện tại để ghi nhận lại toàn bộ các kỳ.

## Payroll và Finance

Salary type tháng/ngày/giờ/chấm công; từng earning/deduction giữ nguồn, công thức, hiệu lực, chính sách và người duyệt. Thay lương giữa kỳ phải tách đoạn hiệu lực; thiếu dữ liệu chấm công chặn chốt.
Backend tính xác định; không LLM. Không hardcode thuế/bảo hiểm/khấu trừ hay phạt tiền chưa xác minh.
Gross/net, salary advance, lawful deductions, allowance, overtime, bonus và commission là dòng riêng. Unique source references chống double-count commission và advance.

Close và payment là hai bước khác nhau: SALARY_EXPENSE hiện là dòng tiền, không thay thế salary payable/accrual. Mỗi posting/payment có idempotency key, snapshot số tiền; cập nhật đa document trong transaction. Adapter Accounting chỉ mở sau ACC-01, không ghi chi phí lần hai khi trả tiền. Payslip chỉ phát hành sau bước được chính sách cho phép.

## Quyền và riêng tư

Tách quyền hồ sơ, hợp đồng, compensation, KPI, attribution, commission, payroll review/approve/pay và self-service. Guard hiện dùng OR: không khai báo hai quyền rồi hiểu là AND. Mỗi service áp ownership + store/team/customer assignment scope trước query; self-service lấy employee từ JWT, không tin employeeId client. Cần thống nhất vai trò HR/payroll chuyên biệt và quyền quản trị hiện hữu trước khi mở dữ liệu lương.

AI tool không gửi raw hợp đồng/lương cá nhân không cần thiết cho provider. Mặc định tổng hợp tối thiểu, công bố kỳ/định nghĩa/giới hạn. Không log prompt hoặc hồ sơ nhạy cảm. Retention, quyền export, che dữ liệu và truy cập ngoài phạm vi phải được thiết kế trước upload hồ sơ.

## UI / Mobile và nghiệm thu

Admin dự kiến: nhân viên → lịch/chấm công → KPI retail/wholesale → hoa hồng → payroll/approval/payslip → labor cost. Bộ lọc theo employee/department/store/channel/period; drill-down về chứng từ. Làm mockup và xin duyệt trước code UI theo workflow hiện hữu.
Mobile bổ sung workspace theo quyền: bán lẻ (POS/scanner/product/personal KPI/time/payslip), bán sỉ (portfolio/visit/price/quotation/order/stock/collection/target), quản lý (team/approval/cost). Tái sử dụng ApiClient, giữ Commerce hiện hữu. Vị trí chỉ khi có mục đích, thông báo và giới hạn được duyệt.

Các ca nghiệm thu bắt buộc cho nhóm sau:

| Nhóm | Ca cần kiểm thử (chưa chạy) |
|---|---|
| Attribution | salesperson khác cashier; nhiều người/tổng >100%; online unallocated; sửa đồng thời; audit; quyền khác store |
| KPI | retail/wholesale; baseQuantity; hủy; hoàn một phần/khác kỳ; thiếu giá vốn/giờ công; target 0; người mới giữa tháng |
| Commission | bán chịu/chưa thu; thu nhiều đợt; callback/retry; policy đổi giữa kỳ; nhiều lượt hoàn; approved/paid không sửa trực tiếp |
| Payroll | salary đổi giữa kỳ; thiếu attendance; tính lại không trùng; lock; adjustment; self/other payslip; tổng payroll đối soát Finance |
| Security / AI | STAFF thiếu quyền, CUSTOMER, IDOR, branch/customer scope; tool access vượt quyền; payload tối thiểu; không phát sinh ghi từ AI |
| Integration | Mongo unique indexes + transaction rollback/concurrency; HTTP JWT; web/mobile E2E; UI mockup và nghiệm thu thật |

## Các quyết định chưa có

Chủ cửa hàng cần chốt: người đủ điều kiện hưởng doanh số, split/rounding, quyền sửa attribution, tiêu chí KPI/weights/caps/proration, điều kiện cash eligible và clawback, tỷ lệ/tiers hoa hồng, cấu trúc lương/overtime/allowance, quy trình duyệt/chốt/trả, phạm vi HR/admin và retention.
Quy định lao động/bảo hiểm/thuế Việt Nam: **NOT RESEARCHED / NOT APPLIED** trong nhóm nền tảng này. Trước Payroll phải tra cứu nguồn chính thức đang hiệu lực và được người phụ trách nghiệp vụ xác nhận; không suy ra tỷ lệ từ tài liệu cũ.
