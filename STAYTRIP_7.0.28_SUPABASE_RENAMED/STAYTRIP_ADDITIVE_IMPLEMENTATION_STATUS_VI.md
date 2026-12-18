# StayTrip — ghi nhận phần bổ sung trên nền mã nguồn 7.0.28

## Nguyên tắc
- Giữ nguyên các luồng/chức năng hiện có; không thay package Android `com.globalhome.app`, iOS bundle `com.globalhome.app`, Expo scheme, backend API cũ hoặc cấu trúc dữ liệu hiện hữu.
- Chỉ thêm danh mục thương mại StayTrip và màn hình xem bảng giá.
- Tên hiển thị Expo đổi thành StayTrip; đây không phải thay đổi package/bundle ID.

## Phần đã thêm trong bản này
- `shared/staytrip-business.js`: nguồn cấu hình tập trung cho mô hình 0% hoa hồng, 2 tin miễn phí đầu tiên và 9 mức giá đề xuất VND/USD.
- `mobile/App.js`: thêm màn hình “Gói dịch vụ StayTrip” có thể mở từ Tài khoản; không thay thế các màn hình cũ.
- `mobile/app.json`: tên hiển thị Expo là StayTrip; giữ nguyên slug, scheme và định danh ứng dụng native để tránh làm mất liên kết app hiện tại.
- `test/staytrip-business.test.js`: kiểm tra cấu hình giá và chính sách thương mại.

## Chưa được bật — cần tích hợp tiếp trước khi thu tiền thật
- Thanh toán VIP/TOP/gói thành viên, xác minh webhook và tự động kích hoạt quyền lợi.
- Enforce giới hạn 2 tin miễn phí ở máy chủ (không chỉ ở giao diện).
- Tự động hết hạn/ẩn tin theo gói và thời hạn đăng.
- Tự động ẩn tin theo ngưỡng báo cáo hợp lệ, chống báo cáo trùng và quy trình kháng nghị.
- Gói Basic/Pro/Business cần chốt quota/quyền lợi chi tiết để tránh thu phí trùng với VIP/TOP.
- Định giá quốc tế hiện là mức tham khảo USD; cần bảng giá theo quốc gia, thuế, phí cửa hàng và chính sách Apple/Google trước khi bán.

## Cấu hình backend hiện tại
Bản gốc vẫn sử dụng API/SQLite cũ cho các luồng ứng dụng chính. Phần Supabase trong archive là nền tảng tích hợp, chưa phải backend thay thế hoàn chỉnh. Không được coi thanh toán hay các automation trên là đang chạy production.
