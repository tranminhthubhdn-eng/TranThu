# BÁO CÁO SỬA CHẤT LƯỢNG NGÔN NGỮ — GLOBAL HOME 7.0.26
Ngày kiểm tra: 13/12/2026

## Phạm vi thay đổi
- Giữ nguyên phiên bản ứng dụng 7.0.26.
- Giữ nguyên 26 ngôn ngữ và 10 danh mục đã chốt.
- Sửa 25 chuỗi giao diện Bengali (`bn`) từng bị dùng nguyên văn tiếng Anh trên Web và Mobile.
- Giữ nguyên tên thương hiệu GLOBAL HOME.
- Đồng bộ bản dịch Bengali cho Web, iOS và Android thông qua từ điển Mobile dùng chung.
- Thêm `lib/localization-quality.js` để phát hiện chuỗi tiếng Anh trùng nguyên văn; các thuật ngữ dùng chung/được vay mượn đã biết được ghi rõ trong danh sách ngoại lệ theo ngôn ngữ.
- Nâng cấp `scripts/localization-audit.js` để báo cáo khóa thiếu, giá trị rỗng, sai kiểu, sai placeholder và chuỗi tiếng Anh trùng nguyên văn.
- Thêm kiểm thử hồi quy ngăn lỗi tiếng Anh nguyên văn quay trở lại.

## Kết quả kiểm thử

### `npm run i18n:audit`
- Ngôn ngữ được chọn: 26
- Ngôn ngữ có từ điển Web và Mobile đầy đủ: 26/26
- Khóa bị thiếu: 0
- Giá trị rỗng: 0
- Sai kiểu dữ liệu: 0
- Sai placeholder: 0
- Chuỗi tiếng Anh trùng nguyên văn ngoài danh sách ngoại lệ: 0
- Kết quả: PASS

### `npm test`
- Tổng số kiểm thử: 143
- PASS: 139
- FAIL: 0
- SKIP: 4
- Kết quả: PASS

Bốn kiểm thử bị bỏ qua vẫn là nhóm kiểm thử pipeline hình ảnh phụ thuộc thư viện Sharp chưa được cài trong môi trường xác thực này; bản sửa ngôn ngữ không thay đổi phần đó.

## Giới hạn xác nhận
Đây là kiểm tra tĩnh trên mã nguồn. Phát hiện trùng nguyên văn tiếng Anh không thể phát hiện mọi bản dịch sai nghĩa, thiếu tự nhiên hoặc không phù hợp văn hóa. Danh sách ngoại lệ có các từ quốc tế/tên thương hiệu như GLOBAL HOME, Hotel, Villa, Resort, Email và một số thuật ngữ được dùng phổ biến tại ngôn ngữ tương ứng. Chưa có xác nhận rà soát bởi người bản ngữ cho toàn bộ 26 ngôn ngữ và chưa kiểm tra trực quan trên thiết bị iOS/Android thật.

## Kết luận
Bản sửa Bengali và bộ kiểm tra tự động đã đạt các phép kiểm tra nêu trên. Đây là bản cập nhật chất lượng ngôn ngữ trong nhánh 7.0.26, không phải xác nhận ứng dụng đã sẵn sàng phát hành lên App Store/Google Play.
