# Lộ trình chuyển VĨ LƯƠNG BUSINESS sang Android Native

## Phạm vi đã chốt

- Repository: `tranviluong8800/1-update-`
- Nhánh duy nhất được phép thay đổi: `fix/video-player`
- Không sửa hoặc merge vào `main`.
- Giữ applicationId/namespace `com.viluong.ai.business`.
- Giữ cấu hình Firebase, Google Drive, API keys, dữ liệu và Release APK V2 signing.
- Không xóa tính năng, không tạo workflow phụ, không xuất ZIP nếu chưa được chủ dự án cho phép.
- Mục tiêu cuối: giao diện và nghiệp vụ chính chạy Android Native; WebView chỉ còn là thành phần tùy chọn cho chức năng duyệt website nếu cần.

## Kiểm kê ban đầu (branch fix/video-player tại commit 171f107d674b71beac73d30419e8f24f2be5b96f)

### Thành phần đang có
- Android launcher hiện là `MainActivity extends BridgeActivity`; ứng dụng hiện khởi tạo Capacitor Bridge/WebView.
- Frontend chính nằm trong `src/App.tsx` và các component React/TypeScript.
- Frontend đang được build thành `dist` rồi đóng vào Android assets qua Capacitor.
- Native Java đã có các thành phần quan trọng: `AiForegroundService`, `AudioCoordinator`, `FloatingBubbleService`, `NotificationReaderService`, `NativeMusicPlaybackService`, `OfflineKwsEngine`, các voice interaction/recognition services, Quick Settings tiles, widgets, `EmbeddedBrowserManager` và `ViLuongBridgePlugin`.
- Firebase Android config và kiểm tra OAuth/package đang được xác thực trong Gradle.
- Workflow build hiện hữu là `.github/workflows/build-apk.yml`; tiếp tục dùng workflow này, không tạo workflow mới.

### Rủi ro phải xử lý trước khi thay launcher
- Dữ liệu nghiệp vụ hiện có một lớp lưu trữ phía web dùng `localStorage` (các key như `vl_inventory`, cùng helper đọc/ghi JSON trong `src/App.tsx`). Cần kiểm kê toàn bộ key và nơi sử dụng trên toàn bộ frontend trước khi thiết kế Room schema.
- Không được chỉ đổi `MainActivity` sang Activity Native mới: nhiều dịch vụ và cầu nối hiện tại phụ thuộc vào Capacitor/BridgeActivity và `ViLuongBridgePlugin`.
- Cần phân biệt playback nguồn file/URL trực tiếp với nội dung website/YouTube; khả năng phát nền phụ thuộc nguồn và quyền truy cập của nhà cung cấp.
- Quyền micro, foreground service, overlay, notification listener và tối ưu pin vẫn chịu chính sách Android/MagicOS; Native không tự bỏ qua các giới hạn hệ điều hành.

## Kiến trúc đích

- Kotlin + Jetpack Compose cho giao diện và điều hướng Native.
- Room làm kho dữ liệu nghiệp vụ cục bộ; có migration/import an toàn từ dữ liệu cũ trước khi ngừng frontend.
- Media3/ExoPlayer + MediaSessionService cho nguồn media được hỗ trợ.
- Tái sử dụng và tách dần các dịch vụ Android hiện có; không viết lại AudioCoordinator, trợ lý, notification reader hoặc floating bubble nếu chưa có phân tích tương thích.
- Firebase Android SDK và Google Drive API cho xác thực/đồng bộ; giữ nguyên định danh và hợp đồng dữ liệu.
- WebView chỉ được giữ trong màn hình trình duyệt/web content nếu chức năng đó cần thiết, không làm nền tảng giao diện chính.

## Các giai đoạn và cổng nghiệm thu

1. **Kiểm kê và đặc tả**: lập danh mục tất cả tab, modal, luồng nghiệp vụ, API, storage key, background service, permission, widget, notification, export/print và test hiện có. Không đổi launcher.
2. **Nền tảng Native song song**: thêm cấu trúc Kotlin/Compose và lớp dữ liệu Native mà chưa thay thế luồng đang chạy. Build Release hiện tại phải tiếp tục xanh.
3. **Di trú dữ liệu**: tạo Room schema, bộ nhập dữ liệu cũ, kiểm tra số lượng/bản ghi/quan hệ và cơ chế rollback. Không xóa dữ liệu gốc cho đến khi xác nhận đối chiếu thành công.
4. **Chuyển từng phân hệ**: tổng quan, đơn hàng, khách hàng, kho, trợ lý, lịch sử/thông báo, cài đặt, in/ xuất, đồng bộ. Mỗi phân hệ có kiểm thử chức năng và đối chiếu dữ liệu.
5. **Media và trợ lý nền**: tích hợp Media3 cho nguồn tương thích; giữ một chủ sở hữu playback; kiểm thử màn hình khóa, background, audio focus, cuộc gọi/ngắt quãng, xoay màn hình, PiP và HONOR MagicOS.
6. **Chuyển launcher có điều kiện**: chỉ khi toàn bộ cổng nghiệm thu đạt mới chuyển điểm vào ứng dụng sang Native; giữ đường rollback trong nhánh phát triển.
7. **Release verification**: kiểm tra package, version, Firebase OAuth, Google Drive, chữ ký V2, APK install/upgrade và test trên thiết bị HONOR. Không tuyên bố đạt kiểm thử thiết bị nếu chưa chạy trên thiết bị thật.

## Quy tắc báo cáo

- Báo ngay lỗi/rủi ro ảnh hưởng dữ liệu, quyền nền, tương thích HONOR, build hoặc ký APK.
- Gợi ý tính năng mới phải tách khỏi công việc bảo toàn chức năng; không tự ý thêm tính năng làm thay đổi phạm vi.
- Chỉ đánh dấu một tính năng hoàn tất khi đã có bằng chứng kiểm thử tương ứng.

## Baseline cleanup discovered during migration audit

- Keep one authoritative Gemini key manager: the seven-slot API key manager. The legacy Gemini service-key value remains readable for migration compatibility, but is no longer presented as a second editable field.
- Keep the three specialized service keys (weather, YouTube Data, and Maps) separate because they serve distinct integrations.
- Firebase Web configuration remains in its dedicated six-field configuration panel. Remove the duplicate standalone Project ID editor.
- Remove the misleading localStorage-only “Firebase sync/restore” controls. Keep manual offline JSON import/export and the actual Google Drive backup/restore panel.
- Assistant speech-unlock guidance must have one app-wide presentation. Wake-word and recognition hints use the shared notification capsule rather than creating another assistant banner.
- Preserve the single assistant floating entry point and do not merge business-critical confirmations (bank deposits, order read-back, calendar updates) into generic notices.

