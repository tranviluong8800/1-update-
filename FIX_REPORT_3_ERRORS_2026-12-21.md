# VĨ LƯƠNG BUSINESS — sửa tiếp 3 lỗi đã chốt

Ngày: 2026-12-21  
Nguồn làm việc: `update-moinhat-main(20261220-151759).zip` (107,560,289 bytes). ZIP nguồn đã kiểm tra toàn vẹn trước khi giải nén.

## 1. AI trả lời sai ngữ cảnh / cấu hình Provider-Model

**Đã sửa:** `src/components/TabAssistant.tsx`

- Nhánh dự phòng Gemini trực tiếp trên APK trước đây chỉ gửi câu hỏi mới, không gửi lịch sử hội thoại và dữ liệu nghiệp vụ; đồng thời chỉ nhận văn bản nên không chuyển tiếp được các lệnh có cấu trúc.
- Đã bổ sung lịch sử hội thoại gần nhất (tối đa 10 lượt), dữ liệu doanh thu/công nợ/tồn kho/khách hàng và system instruction riêng.
- Yêu cầu Gemini trả JSON có `reply` và `actionType`; chuyển tiếp các trường hành động nhạc/phim, mua sắm, liên hệ, ứng dụng và tìm kiếm để luồng thực thi hiện có xử lý.
- Luồng API Key Manager có slot cấu hình vẫn dùng Provider/Model của slot. Nhánh legacy Gemini chỉ là dự phòng khi không có slot API đang cấu hình; nhánh này vẫn dùng Gemini 2.5 Flash vì khóa legacy hiện chỉ lưu khóa Gemini, không có metadata Provider/Model riêng.

## 2. Trợ lý chạy nền / đọc thông báo

**Đã sửa:**
- `android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java`
- `android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java`

- Hợp nhất việc đối soát dịch vụ nền từ Notification Reader qua `AiForegroundService.reconcileBackgroundService(...)`, thay cho đoạn tự start/skip dịch vụ riêng và nuốt lỗi.
- Thêm log phân biệt listener kết nối/ngắt kết nối, thông báo không có nội dung đọc được, thông báo được đưa vào hàng đợi TTS và lỗi đối soát FGS.
- Khi Android không cấp được foreground-service type `microphone` lúc tiến trình được khởi động lại từ nền, ghi rõ `BACKGROUND_MIC_NOT_ACTIVE` và diagnostic transition; không giả báo KWS đang nghe.
- Không đổi thuật toán KWS, AudioRecord, câu gọi hoặc luồng AudioCoordinator.

**Giới hạn:** Android/MagicOS có thể chặn khởi chạy microphone foreground service từ nền. Phần này đã có log chẩn đoán và đối soát service; trạng thái KWS/đọc thông báo thực tế sau khi khóa màn hình vẫn cần kiểm thử trên HONOR thật và xác nhận quyền Notification Access.

## 3. Mở nhạc khi màn hình khóa nhưng không phản hồi

**Đã sửa:**
- `android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java`
- `src/utils/capacitorBridge.ts`
- `src/services/mediaSearchService.ts`
- `src/services/mediaPlayerStore.ts`
- `src/components/TabAssistant.tsx`

- Khi Android phát hiện màn hình khóa, lệnh YouTube được lưu để tiếp tục sau khi mở khóa.
- Native TTS được yêu cầu đọc rõ: “Em chưa thể mở nhạc khi màn hình đang khóa. Anh mở khóa điện thoại giúp em nhé. Em đã lưu lệnh và sẽ tiếp tục mở nhạc sau khi mở khóa.”
- Trạng thái `pendingUnlock` được truyền từ native bridge về TypeScript; nội dung trả lời trên giao diện cũng phản ánh đúng giới hạn, không báo sai là nhạc đã mở.
- Tránh phát lặp câu xác nhận từ JS khi native TTS đã xếp câu thông báo khóa màn hình vào hàng đợi.
- Log `LOCKED_MEDIA_DEFERRED` ghi nhận lệnh đã được lưu và câu phản hồi native đã được xếp hàng. Lỗi khởi tạo/phát TTS vẫn được ghi bởi AudioCoordinator.

## Bảo toàn

- `applicationId`: `com.viluong.ai.business` — không đổi.
- Không đổi package, phiên bản Gradle/AGP/SDK, kiến trúc hoặc các tính năng khác.
- Không chỉnh sửa `OfflineKwsEngine.java`, `AudioCoordinator.java`, model KWS, wake word hoặc ngưỡng nhận diện.
- Giữ nguyên các dịch vụ Native Music, Notification Reader, Floating Bubble và các tính năng hiện có.

## Kiểm tra đã chạy

- ZIP nguồn đầu vào: `ZipFile.testzip()` — PASS, không phát hiện entry hỏng.
- TypeScript/TSX transpile syntax: 64 file, 0 lỗi cú pháp.
- Java parser: 21 file, 0 lỗi cú pháp.
- Android XML: 34 file, 0 lỗi parse.
- GitHub Actions workflow YAML: parse được; 9 khối `run:` qua `bash -n`.
- Kiểm tra applicationId: vẫn là `com.viluong.ai.business`.
- KWS engine file còn nguyên trong cây nguồn.

## Chưa thể xác nhận

- `tsc --noEmit`: chưa chạy được do thiếu `node_modules` / `vite/client`; `npm run build` cũng dừng vì chưa cài Vite (`vite: not found`).
- Gradle compile/APK: chưa chạy được; Gradle Wrapper cần tải Gradle 9.8.2 nhưng môi trường không phân giải được `services.gradle.org` (`UnknownHostException`). Android SDK cũng không được cài trong môi trường này.
- Chưa có thiết bị HONOR/ADB để chạy thử màn hình khóa, phát nhạc, Notification Access, KWS và logcat thực tế.
- Vì vậy không tuyên bố APK/GitHub Actions đã build thành công hoặc 3 lỗi đã được xác nhận hết trên điện thoại. ZIP bàn giao là mã nguồn đã cập nhật, có báo cáo kiểm tra và giới hạn ở trên.
