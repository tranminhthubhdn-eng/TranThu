GLOBAL HOME 7.0.27 – BẢN XEM TRƯỚC iPHONE

Mở nhanh: giải nén ZIP, mở thư mục PREVIEW_IPHONE và mở index.html bằng Safari trên iPhone (hoặc tải index.html lên một dịch vụ host tĩnh riêng tư rồi mở URL).

Bản preview HTML này mô phỏng giao diện trang chủ, chi tiết tin đăng, Báo cáo tin đăng, Chặn người đăng và mục Tài khoản/Cài đặt. Các thao tác chỉ hiển thị thông báo mô phỏng, không gửi dữ liệu lên máy chủ.

Để chạy ứng dụng Expo thực tế: trên máy tính cài Node.js, vào thư mục mobile, chạy npm install rồi npx expo start. Không thể chạy Expo Snack nguyên trạng do App.js dùng module ../public của dự án và backend/API chưa được triển khai.

TRƯỚC KHI PHÁT HÀNH: điền URL công khai thực tế cho privacyPolicyUrl, termsOfUseUrl, accountDeletionUrl trong mobile/app.json; thay thông tin [CẦN ĐIỀN] trong các trang HTML bằng pháp nhân/chủ sở hữu và email hỗ trợ thật; triển khai các trang này qua HTTPS. API URL vẫn là placeholder, vì vậy EAS production build sẽ chủ động bị chặn cho đến khi có máy chủ HTTPS thật.
