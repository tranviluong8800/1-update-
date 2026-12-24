# Giai đoạn 3 — Native UI song song

## Mục tiêu
Dựng nền giao diện Android Native bằng Kotlin + Jetpack Compose theo phong cách Liquid Glass, giữ ứng dụng hiện tại hoạt động cho đến khi từng màn hình và nghiệp vụ được chuyển đổi, nối dữ liệu và kiểm thử.

## Đợt nền tảng đầu tiên
- Thêm Compose compiler plugin Kotlin 2.5.0; Compose 1.12.0 dùng API 37.0, phù hợp compileSdk 37 và không cần đổi SDK.
- Thêm Compose BOM 2026.08.00, Material 3 và Activity Compose.
- Tạo NativeShellActivity không exported, không phải launcher.
- Giữ MainActivity hiện tại làm launcher; không thay WebView, Firebase, Drive, Room, dịch vụ giọng nói, thông báo, media hay in ấn.
- Tạo khung 7 tab và 3 phân mục Bán hàng có thể chuyển đổi trong shell thử nghiệm.
- Thiết kế kính xanh dương/xanh ngọc/tím, viền sáng, nền gradient và thanh điều hướng trung tâm nổi bật.

## Chưa hoàn thành
- Shell chưa nối với Room/localStorage/Firebase/Google Drive.
- Các thao tác tạo/sửa/xóa đơn, khách hàng và kho chưa nối nghiệp vụ hiện tại.
- Các tab Web, Trợ lý AI, Đọc tin, Lịch sử và Cài đặt chưa chuyển chức năng.
- Chưa chuyển Native shell thành launcher.
- Chưa xác nhận hiển thị/thao tác thực tế trên thiết bị HONOR.
- Chưa xác nhận build Release APK hoặc chữ ký V2 cho commit của đợt này.

## Quy tắc bất biến
- Chỉ thay đổi nhánh fix/video-player.
- Giữ package com.viluong.ai.business, versionCode/versionName, cấu hình ký Release và dịch vụ native hiện có.
- Không xóa hoặc thay thế MainActivity trong giai đoạn chạy song song.
- Không chạy migration dữ liệu mới chỉ để dựng giao diện.
- Không tuyên bố giai đoạn 3 hoàn tất cho đến khi tất cả màn hình, hành vi, dữ liệu và tích hợp được kiểm thử.
