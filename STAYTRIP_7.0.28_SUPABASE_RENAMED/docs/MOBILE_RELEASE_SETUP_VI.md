# Thiết lập phát hành Mobile — GLOBAL HOME 7.0.26

Tài liệu này ghi rõ các giá trị môi trường bắt buộc; không dùng URL hoặc Expo project ID giả.

## Thông tin chủ dự án cần cung cấp

- `EXPO_PUBLIC_API_BASE_URL`: origin HTTPS production thật, ví dụ `https://api.ten-mien-cua-ban.vn` (không có path/query).
- `EAS_PROJECT_ID`: UUID project lấy từ Expo dashboard hoặc `eas project:info` sau khi liên kết project.

Không điền giá trị ví dụ vào bản phát hành. Không commit secrets vào Git.

## Tạo lockfile và cài dependency

Chạy trong thư mục `mobile/` trên máy có kết nối npm registry:

```bash
npm install --package-lock-only --ignore-scripts
npm ci
npx expo-doctor
```

`package-lock.json` phải được commit cùng `package.json`. Không tạo lockfile rỗng hoặc lockfile chỉ chứa dependency gốc vì sẽ không khóa cây dependency bắc cầu.

## Kiểm tra cấu hình EAS

```bash
EAS_PROJECT_ID="<UUID-thật>" \
EXPO_PUBLIC_API_BASE_URL="https://<API-domain-thật>" \
npx expo config --type public
```

Sau khi preflight đạt mới chạy `eas build --platform ios --profile production` và `eas build --platform android --profile production`. Cần tài khoản Expo/EAS và chứng chỉ ký tương ứng.

`mobile/app.config.js` đã được bổ sung kiểm tra fail-fast: EAS/production build sẽ dừng với thông báo rõ ràng nếu thiếu `EAS_PROJECT_ID`.
