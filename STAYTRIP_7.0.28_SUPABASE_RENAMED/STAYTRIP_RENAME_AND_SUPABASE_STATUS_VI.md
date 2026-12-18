# StayTrip 7.0.28 — Báo cáo cập nhật tên dự án và nền tảng Supabase

## Đã cập nhật trong gói mã nguồn này
- Tên hiển thị Expo: `StayTrip`.
- Expo slug và scheme: `staytrip`.
- Android applicationId: `com.staytrip.app`.
- iOS bundle identifier: `com.staytrip.app`.
- Tên package Node và mobile: `staytrip-server` / `staytrip`.
- Đồng bộ phiên bản health endpoint về `7.0.28`.
- Đổi nhãn thương hiệu hiển thị trên Web và các trang pháp lý sang StayTrip; giữ nguyên thông tin liên hệ/nhà vận hành được cung cấp trong tài liệu.
- Giữ nguyên các tệp ảnh/icon gốc; không thêm logo mới.
- Sửa đường dẫn import của React Native để dùng nguồn chia sẻ `public/i18n.js` và `public/categories.js` hiện có.
- Đổi khóa cookie lưu cục bộ sang `staytrip_session_cookie` cho app định danh mới.
- Giữ schema Supabase, client adapter và Edge Function xóa tài khoản hiện có; bổ sung hướng dẫn cấu hình biến môi trường.

## Những gì chưa được hoàn tất — cần nói rõ
- Màn hình/luồng chính của mobile vẫn gọi API REST cũ bằng cookie. `mobile/lib/supabase.js` là adapter Supabase, chưa thay thế toàn bộ backend.
- Dữ liệu SQLite hiện có chưa được migrate sang PostgreSQL.
- Supabase SQL chưa được chạy trên project thật; Edge Function chưa deploy và chưa được kiểm thử với tài khoản thật.
- Thanh toán VietQR/SePay/Casso, RevenueCat, kích hoạt VIP/TOP, quota 2 tin miễn phí và tự động hết hạn/ẩn tin chưa được triển khai end-to-end.
- Cấu hình `apiBaseUrl` vẫn là placeholder riêng cho API REST cũ. Không thay URL này bằng Supabase URL vì hai dịch vụ có hợp đồng API khác nhau.
- Các URL GitHub Pages được đặt theo repo dự kiến `staytrip`; chỉ hoạt động sau khi repo được tạo và bật GitHub Pages.
- Expo project UUID hiện có được giữ lại để tránh tự ý tạo liên kết dự án khác. Cần xác nhận/đổi tên project trên Expo account trước khi build phát hành với slug mới.
- Chưa cài dependencies mobile, chưa chạy Expo Doctor, chưa export Web/Android/iOS, chưa tạo APK/AAB/IPA và chưa thử trên thiết bị thật.

## Kiểm thử đã chạy
- `node --test`: 146 tests, 142 passed, 0 failed, 4 skipped.
- 4 skipped liên quan pipeline xử lý ảnh cần dependency native `sharp` thực tế trong môi trường test.
- Kết quả này chỉ xác nhận bộ test Node hiện có; không chứng minh app native/Web production đã build hoặc backend Supabase đang hoạt động.

## Cấu hình cần người sở hữu project cung cấp
1. Supabase Project URL và Publishable key (chỉ cấu hình trong `mobile/.env` hoặc EAS environment; không commit secret).
2. URL HTTPS thật của API REST cũ nếu vẫn giữ backend đó trong giai đoạn chuyển đổi.
3. Xác nhận GitHub Pages đã publish tại repo `staytrip`.
4. Xác nhận Expo project UUID/owner sau khi đổi slug.

Không đặt Supabase `service_role` key vào ứng dụng mobile, biến `EXPO_PUBLIC_*`, GitHub hoặc bất kỳ file client nào.
