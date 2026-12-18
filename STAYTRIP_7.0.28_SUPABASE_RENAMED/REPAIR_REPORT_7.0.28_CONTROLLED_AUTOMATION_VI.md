# Báo cáo cập nhật StayTrip 7.0.28 – Tự động hóa có kiểm duyệt

Ngày thực hiện: 18/12/2026

## Phạm vi đã sửa

1. Đồng bộ 10 shortcut danh mục trên màn hình chủ mobile với taxonomy dùng chung ở `public/categories.js`.
   - `travel_agency` đổi thành `travel_company`.
   - `cruise_tour` đổi thành `tour_cruise`.
2. Thêm kiểm thử hồi quy `test/mobile-category-parity.test.js` để bảo đảm thứ tự và mã danh mục mobile khớp đúng danh mục dùng chung.
3. Bổ sung GitHub Actions kiểm thử backend và kiểm tra metadata Expo khi push/pull request.
4. Bổ sung workflow phát hành thủ công: preview có thể build thủ công; production yêu cầu GitHub Environment `release-approval` có reviewer. Workflow chỉ tạo build EAS, KHÔNG tự gửi lên App Store/Google Play.
5. Cập nhật mô tả gói thành StayTrip.

## Kết quả kiểm thử trong môi trường hiện tại

- `npm test`: 147 test; 143 đạt, 0 lỗi, 4 bỏ qua.
- Bốn test bỏ qua vẫn liên quan tích hợp xử lý ảnh cần cài `sharp` native.
- `npm run config:audit`: 10/11 kiểm tra đạt. Còn thiếu `mobile/package-lock.json`.
- ZIP gốc kiểm tra trước khi sửa: 118 entries, CRC hợp lệ.

## Việc chưa thể hoàn tất trong bản cập nhật này

- Không tạo được `mobile/package-lock.json`: lệnh `npm install --package-lock-only` hết thời gian chờ do không lấy được metadata gói trong môi trường hiện tại. Không tạo lockfile giả.
- Chưa có API HTTPS production thực tế và chưa có xác nhận quyền truy cập Expo/EAS; vì vậy không thể build hoặc phát hành app thực tế.
- Backend vẫn là REST + SQLite; Supabase chưa thay thế hoàn chỉnh. Không tự chuyển cơ sở dữ liệu hoặc đổi luồng xác thực khi chưa có project Supabase, thông tin kết nối an toàn và kế hoạch migrate/rollback.
- Chưa triển khai end-to-end thanh toán, webhook đối soát, VIP/TOP, hạn mức tin và hết hạn tin; không đánh dấu các nghiệp vụ này là hoàn thành.
- Chưa chạy Expo Doctor, cài dependencies mobile, build Android/iOS/Web hoặc kiểm thử thiết bị thật.

## Kiểm duyệt và an toàn phát hành

Workflow production cần cấu hình GitHub Environment tên `release-approval` và thêm reviewer. Cần cấu hình GitHub Secrets `EXPO_TOKEN`, `EXPO_PUBLIC_API_BASE_URL`, `EAS_PROJECT_ID`. Chưa cấu hình auto-submit lên store. Không đưa secret vào file `.env` được commit hoặc mã nguồn client.

## Kết luận

Đây là bản cập nhật sửa đồng bộ danh mục và bổ sung khung CI/release có kiểm duyệt; chưa phải bản production-ready. Không được phát hành công khai cho đến khi xử lý hết các mục còn thiếu và có kết quả build/test trên thiết bị thật.
