# Báo cáo chỉnh sửa Home Screen StayTrip 7.0.28

## Đã cập nhật
- Thiết kế lại Home Screen React Native trong `mobile/App.js` theo bố cục Header/Hero, thanh tìm kiếm nổi, hai CTA, lưới danh mục 2x5, tin nổi bật cuộn ngang, banner phụ và bottom navigation 5 mục.
- Thay ảnh hero bằng ảnh biệt thự nghỉ dưỡng ban ngày có hồ bơi vô cực, biển và hàng dừa.
- Đưa 10 ảnh minh họa danh mục vào `mobile/assets/categories/` và tham chiếu trực tiếp bằng `require` để Metro/Expo đóng gói được.
- Giữ nguyên mã danh mục chuẩn: room, property_home, hotel, restaurant, office_space, resort_villa, homestay, transport_ticket, travel_company, tour_cruise.
- Thẻ tin nổi bật lấy từ `listings` hiện có; không chèn tin mẫu, giá hoặc địa chỉ giả. Nhãn VIP chỉ xuất hiện nếu bản ghi có cờ VIP/featured.
- Các nút điều hướng tiếp tục chuyển tới những tab chức năng hiện có; chuông trên Home mở hộp thư.

## Kiểm tra
- `npm test`: 144 passed, 0 failed, 4 skipped (tổng 148).
- Bổ sung `test/mobile-home-layout.test.js` để kiểm tra nhãn giao diện, khu vực cuộn ngang, nút đăng tin và đủ 10 ảnh danh mục.
- `node --check mobile/App.js` không báo lỗi cú pháp JavaScript thuần.

## Giới hạn xác minh
- Chưa chạy Expo/Metro bundler, Expo Doctor, Android/iOS build hoặc thử trên thiết bị thật trong môi trường này. Vì vậy báo cáo này xác nhận mã nguồn và bộ kiểm thử Node, không khẳng định ứng dụng đã build/chạy hoàn chỉnh trên iOS/Android.
- 4 test hiện có tiếp tục bị skip do môi trường kiểm thử không cài native dependency `sharp`.
