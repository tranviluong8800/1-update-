# Changelog

## 2026-12-20 — Native Music Background status
- Included current Native Music Playback Service / MediaSession integration work.
- Preserved assistant TTS, assistant voice, notification/order reader voice, independent assistant volume, and wake word `ok trợ lý`.
- Tests A (Home/tab switch), B (screen lock), C (wake word/TTS coexistence), and D (device logcat + completed APK build) remain **NOT TESTED / NOT VERIFIED** on a physical HONOR device.
- Direct audio URL playback is the supported Native Player path; embedded YouTube background playback is not verified.
- See `README_TEST_STATUS_2026-12-20.md` for exact test procedure and limitations.



## 2026-12-21 — tiếp tục sửa 3 lỗi AI / nền / màn hình khóa
- AI fallback Gemini trên APK gửi kèm lịch sử hội thoại và dữ liệu nghiệp vụ; hỗ trợ phản hồi JSON/action thay vì chỉ trả văn bản.
- Notification Reader đối soát vòng đời foreground service tập trung và ghi log kết nối/ngắt kết nối, TTS route, nội dung bị ẩn và lỗi nền.
- Lệnh YouTube khi màn hình khóa trả đúng trạng thái chờ mở khóa, hiển thị lời nhắc rõ ràng và xếp lời nhắc native TTS; tránh đọc lặp.
- Báo cáo chi tiết: `FIX_REPORT_3_ERRORS_2026-12-21.md`.
