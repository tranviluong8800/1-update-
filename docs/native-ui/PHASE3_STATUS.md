# Giai đoạn 3 — Native UI song song

## Mục tiêu

Dựng giao diện Android Native bằng Kotlin + Jetpack Compose theo Liquid Glass, chạy song song với ứng dụng hiện tại. Không chuyển launcher và không xóa WebView cho đến khi từng phân hệ đã đạt tương đương chức năng, dữ liệu và kiểm thử thực tế.

## Đã có trên nhánh `fix/video-player`

- Compose Native Shell với 7 mục điều hướng chính và điều hướng Bán hàng.
- Tổng quan đọc các bản ghi đơn hàng, khách hàng và kho từ Room Native.
- Bán hàng Native có màn tạo/sửa/xóa đơn, khách hàng và kho; repository giữ payload JSON đầy đủ theo UID trong Room.
- Kho Native có thể thêm nhiều ảnh (nén JPEG, lưu `imageUrl/imageUrls`), liên kết video, năm sản xuất và bảo hành; nội dung JSON cũ được giữ lại khi sửa mục kho.
- Đơn hàng Native giữ ảnh máy `productImage` và liên kết `customerId` khi khớp khách đã lưu.
- Trợ lý AI Native dùng lại cầu nối câu lệnh, lịch sử hội thoại hiện tại và `AudioCoordinator`; không tạo bộ thu âm song song.
- Đọc thông báo Native dùng `NotificationReaderService` và giữ công tắc độc lập với trợ lý giọng nói.
- Lịch sử Native đọc snapshot Room, quản lý gợi ý chủ động, gửi các hành động nghiệp vụ về handler hiện có.
- Cài đặt Native có thông tin cửa hàng, AI API Key 7 khe, khóa dịch vụ phụ trợ, cấu hình giọng nói, quyền đọc thông báo, lựa chọn 20 mẫu hóa đơn, cấu hình máy in Wi-Fi, sao lưu/khôi phục JSON và Google Drive.
- Hóa đơn Native chọn đơn từ Room, xem trước, chọn mẫu/khổ giấy/các trường in và gửi lệnh qua Bluetooth, Wi-Fi RAW TCP hoặc Android Print Manager.
- Native Shell vẫn là lớp giao diện song song; MainActivity/launcher hiện có không bị thay thế.

## Kiểm tra build gần nhất

- Release #958, #959, #962 và #963: SUCCESS.
- Release #963 trên commit `9a9e6f4c3d81d1787a3d75081fd662f6f73b5996`: TypeScript, frontend bundle, đồng bộ Android, kiểm tra 5 widget HONOR, Gradle Release, xác minh chữ ký APK V2 và tải artifact đều thành công.
- APK kiểm tra đúng package `com.viluong.ai.business`, versionCode `5`, versionName `1.0.3`.
- SHA-256 chứng thư V2: `7dc10fffdb41ba180599a7865f6e904678fc2a52ee5cc7a0155faea059b1e60e`.

## Các phần còn phải hoàn thiện trước khi nghiệm thu

- Đối chiếu nghiệp vụ đơn hàng Native với React: các phương thức thanh toán, tài khoản ngân hàng, vận chuyển/COD, công nợ, tồn kho theo đơn, ảnh/video và toàn bộ trường dữ liệu. Chưa coi màn tạo đơn hiện tại là tương đương hoàn toàn.
- Đối chiếu kho Native với React: ảnh/video, năm sản xuất, bảo hành, phân loại và ghi chú; bảo đảm cập nhật/xóa không làm mất trường JSON chưa hiển thị trong form.
- Kiểm tra đồng bộ Room ↔ localStorage ↔ Google Drive sau các thay đổi tạo/sửa/xóa từ Native.
- Kiểm tra bản sao JSON/Google Drive khi Room là nguồn dữ liệu mới nhất; xác nhận nhập bản sao cập nhật đồng thời Room và UI cũ.
- Bổ sung và kiểm tra các nghiệp vụ cài đặt còn lại, trạng thái dịch vụ, quyền nền, in và backup trên thiết bị.
- Hoàn tất ma trận parity cho từng tab, modal, quyền, notification, widget, media và tác vụ nền.
- Kiểm thử cài mới/nâng cấp, dữ liệu thật và vòng đời hoạt động trên thiết bị HONOR/MagicOS.

## Cổng nghiệm thu và giới hạn

- Chỉ thay đổi nhánh `fix/video-player`; không sửa hoặc merge `main`.
- Giữ package, version, cấu hình Release V2 signing, Firebase, Google Drive, API Key, dữ liệu và các dịch vụ Android hiện có.
- Không tạo Room schema/migration mới chỉ để hoàn thiện giao diện; không tự xóa dữ liệu cũ.
- Không chuyển launcher từ MainActivity trong giai đoạn song song.
- Build xanh và kiểm tra widget trong CI không thay thế được kiểm thử thao tác trên thiết bị thật.
- **Giai đoạn 3 vẫn đang thực hiện; chưa được tuyên bố hoàn tất.**


## Cập nhật Khách hàng Native — 25-12-2026

- Hồ sơ Native hiển thị thông tin liên hệ, tổng mua, công nợ và lịch sử đơn theo `customerId`/số điện thoại/phoneAliases; đơn có thể mở lại form hiện có để thu nợ hoặc sửa, không tạo luồng lưu đơn thứ hai.
- Có in hồ sơ A4 qua Android Print Manager; WebView in được dọn khi PrintDocumentAdapter hoàn tất.
- Từng đơn hỗ trợ mở system Calendar insert để người dùng xác nhận lịch giao máy và ngày hết hạn bảo hành; parsing ngày hỗ trợ định dạng ISO, DD/MM/YYYY, DD/MM và thời hạn năm/tháng/tuần/ngày, mặc định 12 tháng khi trường bảo hành có nội dung không phải ngày/thời hạn.
- Google Contacts dùng lại dịch vụ People API hiện có và token OAuth/Android Keystore; kiểm tra trùng số trước khi tạo, giữ nguyên contact có sẵn. Không thêm DB schema hoặc quyền Contacts mới.
- CI Release #991 tại commit `af230a6` SUCCESS, V2/package/certificate và artifact đã xác minh. Google Contacts dùng People API hiện có; Google Calendar direct sync dùng `upsertOrderCalendarReminders`/`syncRemindersBatch` với OAuth token hiện tại, không tự đổi tài khoản. Sự kiện cũ cần cập nhật sẽ yêu cầu xác nhận trước PATCH; Calendar `ACTION_INSERT` vẫn là lựa chọn thêm thủ công. Chưa kiểm thử runtime trên HONOR; bản đồ Native vẫn mở geo URI ra app ngoài, chưa có full OSM/OSRM route UI.
