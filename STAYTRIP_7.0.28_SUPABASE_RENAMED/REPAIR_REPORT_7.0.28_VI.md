# StayTrip 7.0.28 — Báo cáo sửa lỗi cấu hình lần 1

## Đã sửa
- Đồng bộ `package-lock.json` ở thư mục gốc từ phiên bản `7.0.27` lên `7.0.28`.
- Đồng bộ cả hai trường `version` ở metadata gốc và `packages[""]`.
- Đã xác nhận `package.json` gốc vẫn là `staytrip-server@7.0.28`.

## Làm rõ về mobile/package-lock.json
- Dự án có hai package Node độc lập: package máy chủ ở thư mục gốc và package Expo ở `mobile/`.
- `mobile/package-lock.json` chưa có. Đây không phải lỗi khiến Expo không chạy; npm có thể cài dependencies từ `mobile/package.json`.
- Tuy nhiên, để cài đặt tái lập chính xác giữa các máy/CI, nên tạo lockfile riêng trong `mobile/` bằng `npm install --package-lock-only` trong thư mục `mobile/` trên máy có kết nối npm registry.
- Tôi đã thử tạo lockfile trong môi trường hiện tại nhưng quá trình phân giải package không hoàn tất, nên không tạo một lockfile giả hoặc tự đoán phiên bản dependency.

## Kiểm thử sau khi sửa
Chạy `node --test` tại thư mục gốc:
- Tổng: 146
- Passed: 142
- Failed: 0
- Skipped: 4

Bốn test bị skip là các test cần dependency xử lý ảnh native `sharp` phù hợp trong môi trường kiểm thử. Kết quả này chỉ áp dụng cho bộ test Node hiện có.

## Chưa thể kiểm thử
- Chưa có máy chủ Internet/staging.
- Chưa có Supabase project URL và publishable key.
- Chưa chạy schema trên Supabase thật, chưa deploy Edge Function.
- Chưa cài dependencies mobile, chưa chạy Expo Doctor, chưa export Web hoặc build Android/iOS.
- Các luồng mobile chính vẫn dùng API REST cũ; chưa chuyển hoàn toàn sang Supabase.

## Kết luận
Lỗi lệch phiên bản root lockfile đã được sửa. Việc thiếu `mobile/package-lock.json` được phân loại là thiếu lockfile để tái lập môi trường, không phải lỗi runtime đã được chứng minh. Không tuyên bố ứng dụng đã sẵn sàng production.
