# GLOBAL HOME 7.0.27 – ghi chú cập nhật

## Đã sửa trong gói mã nguồn
- Đồng bộ version 7.0.27, iOS buildNumber 15 và Android versionCode 15.
- Cấu hình app name, iOS bundleIdentifier, Android package, icon, adaptive icon và splash image.
- Thêm thao tác Báo cáo tin đăng với 3 lý do chọn nhanh.
- Thêm API chặn người đăng theo tài khoản; danh sách tìm kiếm đã đăng nhập ẩn tin của tài khoản bị chặn.
- Thêm liên kết trong Tài khoản đến yêu cầu xóa tài khoản, Chính sách bảo mật và Điều khoản sử dụng.
- Thêm 3 trang HTML pháp lý/xóa tài khoản dạng dự thảo trong public/.
- Thêm bản preview HTML tương tác trong PREVIEW_IPHONE/.

## Chưa thể hoàn tất nếu chưa có thông tin/chạy máy chủ
- Cần chủ sở hữu điền tên pháp nhân/đơn vị vận hành và email hỗ trợ thật trong privacy.html, terms.html, delete-account.html. Đây hiện là bản dự thảo, không được xem là tư vấn pháp lý hoặc chính sách công khai hoàn chỉnh.
- Cần triển khai website qua HTTPS và điền các URL privacyPolicyUrl, termsOfUseUrl, accountDeletionUrl trong mobile/app.json.
- Cần triển khai backend, cấu hình EXPO_PUBLIC_API_BASE_URL HTTPS thật; app.config.js cố ý chặn EAS production build khi API vẫn là placeholder.
- Cần kiểm thử luồng xóa dữ liệu thực tế, bao gồm tin đăng/ảnh/tin nhắn và các bản sao lưu theo chính sách lưu giữ.
- Cần kiểm thử native build trên iOS/Android và review thủ công trên thiết bị thật.

## Kiểm thử tự động
- `npm test`: 144 tests, 140 pass, 0 fail, 4 skipped trong môi trường hiện tại.
- `node --check server.js`: pass.
- Kiểm tra JSON app.json và tồn tại các file icon/splash: pass.
- Chưa thực hiện EAS Build, TestFlight upload, Google Play upload hoặc kiểm thử giao diện native trên thiết bị thật.
