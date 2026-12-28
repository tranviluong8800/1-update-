# VĨ LƯƠNG BUSINESS — Giai đoạn 6A
## Hồ sơ điều phối, kiểm toán kiến trúc và chuẩn bị nghiệm thu Native

- Repository: `tranviluong8800/1-update-`
- Nhánh làm việc: `fix/video-player`
- Mốc mã nguồn ban đầu: `eacd605e749d3a3aa79831fce05d3d579747eb44`
- HEAD đối chiếu mới nhất: `89e973dbd2e57de84f4b5f3661203c3a3693ce1e` (commit Giai đoạn 3; tài liệu 6A mới nhất ở `df0597fb8f9816d534f6cc8cd17cbbc8f4777ed7`)
- `main` đã đối chiếu: `c9d42e2216c77ae5a2c6389e4bc275c280d33fb8` (đã xác minh không thay đổi ở HEAD tài liệu 6A)
- Commit tham chiếu: “Use STREAM_MUSIC as the single native music volume stage”
- Phạm vi tài liệu: Giai đoạn 6A — kiểm toán/chuẩn bị tích hợp; KHÔNG thay thế Giai đoạn 3 hoặc 5.
- Trạng thái: ĐANG THỰC HIỆN. Đây là hồ sơ nền ban đầu, không phải chứng nhận ứng dụng đã Native hoàn toàn hoặc đã nghiệm thu.

> Quy tắc an toàn: chỉ làm trên `fix/video-player`; không sửa `main`; không merge; không thay package, cấu hình ký Release, Firebase, Drive, API keys hoặc dữ liệu; không xóa/giả lập/giảm chức năng; không xuất ZIP nếu chưa được cho phép. Trong lúc Giai đoạn 3/5 còn hoạt động, Giai đoạn 6A ưu tiên kiểm toán và tài liệu; không chỉnh các file mã nguồn đang được hai giai đoạn kia xử lý.

## 1. Mục tiêu Giai đoạn 6A

Chuẩn bị một cơ sở kiểm chứng độc lập để sau khi Giai đoạn 3 và 5 bàn giao, có thể tích hợp và nghiệm thu toàn bộ ứng dụng mà không phải rà soát lại từ đầu.

Đầu ra bắt buộc:
1. Kiểm kê kiến trúc hiện tại và mức độ phụ thuộc Web/Capacitor.
2. Ma trận đối chiếu tính năng cũ với màn hình/dịch vụ Native tương ứng.
3. Kiểm tra ranh giới dữ liệu, nguồn dữ liệu chuẩn, migration và đồng bộ.
4. Ma trận kiểm thử nghiệp vụ, dịch vụ nền, quyền Android, hiệu năng và Release.
5. Danh sách rủi ro, phụ thuộc, lỗi chặn và bằng chứng cần thu thập.
6. Nhật ký tiến độ và bàn giao để chat khác tiếp tục được.

## 2. Bằng chứng đã kiểm tra ở mốc tham chiếu

### 2.1 Android application và kiến trúc UI

- `android/app/build.gradle` khai báo namespace và applicationId là `com.viluong.ai.business`.
- Module Android có cấu hình Compose: Compose BOM, Activity Compose, Compose UI và Material 3.
- Cùng file build vẫn khai báo `implementation project(':capacitor-android')` và `apply from: 'capacitor.build.gradle'`.
- Comment trong build file nêu rõ “existing Capacitor screens remain active during migration”.
- `MainActivity.java` khai báo `extends BridgeActivity`, do đó launcher Activity vẫn dựa trên Capacitor bridge tại mốc tham chiếu.
- Manifest có comment cho biết Compose shell chạy song song và MainActivity vẫn là launcher cho đến khi migration được xác minh.
- Manifest khai báo `.NativeShellActivity` là `exported=false`; cần kiểm tra điều hướng thực tế, mức độ hoàn thiện và đường lui trước khi cân nhắc đổi launcher.
- `package.json` vẫn có React, React DOM, Vite và nhiều gói Capacitor; đây là bằng chứng frontend Web/Capacitor còn tồn tại ở mốc này.

**Kết luận kiểm toán:** Không được tuyên bố APK đã chuyển hoàn toàn sang Android Native ở mốc `eacd605`. Đây là trạng thái chuyển đổi song song: đã có nền Compose/Native, nhưng launcher vẫn là BridgeActivity và dependency Capacitor/Web vẫn còn. Giai đoạn 6 phải xác minh trạng thái mới nhất sau khi Giai đoạn 3/5 hoàn thành, không tự ý tháo Capacitor chỉ dựa trên mục tiêu dự án.

### 2.2 Mức độ chuyển đổi từng màn hình Native

Đã đọc thêm `NativeShellActivity.kt`, `NativeShellOverlayHost.kt`, `ViluongNativeShell.kt`, `NativeNotificationScreen.kt` và `NativeHistoryScreen.kt`:

- `NativeShellActivity` mô tả rõ đây là Parallel Native UI entry point; kiểm tra Firebase UID trước khi hiển thị shell.
- `NativeShellOverlayHost` gắn ComposeView lên content của `MainActivity`, đồng thời giữ một Capacitor bridge và WebView hiện hữu. Host còn đọc/ghi dữ liệu browser cũ qua `evaluateJavascript` và `localStorage`.
- `ViluongNativeShell` có các nhánh Native cho Overview, Sales, Web, Notifications và History. Sales gọi các màn hình tạo đơn, khách hàng và kho; Overview đọc dữ liệu qua `NativeSalesRepository`/ `NativeBusinessDatabase`.
- Trong luồng Compose đã đọc, tab Assistant và Settings chuyển về các tab của ứng dụng hiện hữu qua `NativeShellActivity.openMainAppTab`; một số hành động “mở đầy đủ” từ Notification/History cũng quay lại ứng dụng hiện hữu. Vì vậy chưa thể đánh dấu các tab này đã được thay thế hoàn toàn bằng Native.
- `NativeWebScreen` dùng `EmbeddedBrowserManager`; đây là giao diện Native bao quanh chức năng trình duyệt, không có nghĩa nội dung web bên ngoài đã thành màn hình Native.
- `NativeNotificationScreen` đọc quyền Notification Listener, trạng thái reader và danh sách thông báo native; `NativeHistoryScreen` đọc dữ liệu lịch sử qua DAO. Cần kiểm thử đầy đủ CRUD, phân trang, xóa, đồng bộ và điều hướng.

**Kết luận bổ sung:** Đã có các màn hình Compose và một số luồng nghiệp vụ Native thực tế, nhưng đây là kiến trúc overlay song song trên MainActivity/Capacitor. Assistant/Settings và một số luồng đầy đủ vẫn quay về Web app. A01/A02 tiếp tục IN_PROGRESS/BLOCKED cho đến khi lập đủ feature parity theo từng thao tác và xác minh bàn giao Giai đoạn 3/5.

### 2.3 Runtime, SDK và Release

- `android/variables.gradle`: minSdk 26, compileSdk 37, targetSdk 37.
- `android/build.gradle`: Android Gradle Plugin 9.4.1; Kotlin Compose plugin 2.5.0; có logic đồng bộ JVM target 21.
- `android/app/build.gradle`: Java source/target compatibility 21; Release minify đang tắt.
- Release signing config lấy thông tin từ các biến môi trường `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Không thay đổi các tên/logic này trong Giai đoạn 6A.
- Build script kiểm tra `android/app/google-services.json`, JSON hợp lệ và Android package khớp `com.viluong.ai.business`; sáu biến `VITE_FIREBASE_*` không thay thế file Firebase Android.

### 2.4 Dữ liệu

- `android/app/build.gradle` có dependency `androidx.room:room-runtime:2.8.5` và `room-compiler:2.8.5`.
- Chỉ nhìn thấy dependency không chứng minh Room đã là nguồn dữ liệu chính, không chứng minh đã có đầy đủ Entity/DAO/Database/migration hoặc dữ liệu Web cũ đã được chuyển đổi.
- Chưa xác minh đầy đủ schema, database đang dùng thực tế, backup/restore, tính toàn vẹn và khả năng đọc dữ liệu nâng cấp. Các nội dung này là việc bắt buộc của kiểm toán tiếp theo.

### 2.5 Quyền và dịch vụ nền

Manifest có khai báo các nhóm quyền liên quan đến microphone, notification, foreground service, media playback, wake lock, boot, overlay, contacts, calls/SMS, location, Bluetooth/Wi-Fi, camera và storage/media. Khai báo quyền không đồng nghĩa quyền đã được cấp hoặc luồng sử dụng chạy đúng trên thiết bị thật.

Các lớp đã xác nhận tồn tại tại đường dẫn:
- `MainActivity.java`
- `ViLuongBridgePlugin.java`
- `AudioCoordinator.java`
- `AiForegroundService.java`

Sự tồn tại của các lớp không thay thế kiểm thử vòng đời, quyền runtime, độc quyền microphone, TTS, notification listener, media session và hành vi trên ROM HONOR.
- Trong đoạn `MainActivity.java` đã đọc, cùng một log `Video fullscreen` xuất hiện hai lần liên tiếp với nội dung tương tự. Ghi nhận là điểm cần rà soát log trùng; chưa chỉnh mã vì file này có thể thuộc phạm vi thay đổi của các giai đoạn đang chạy.
- Manifest hiện đặt `android:usesCleartextTraffic="true"`; cần rà soát `network_security_config` và các endpoint thực tế để xác định có cần cleartext hay không. Không tự tắt cờ này khi chưa kiểm tra tương thích.

## 3. Ma trận kiểm toán và nghiệm thu

Trạng thái dùng thống nhất:
- `NOT_STARTED`: chưa kiểm tra.
- `IN_PROGRESS`: đang kiểm tra.
- `PASS`: có bằng chứng kiểm thử đạt.
- `FAIL`: có lỗi tái hiện.
- `BLOCKED`: chờ Giai đoạn 3/5, thông tin hoặc thiết bị.
- `NOT_APPLICABLE`: có lý do xác đáng.

| ID | Nhóm | Nội dung phải chứng minh | Bằng chứng nghiệm thu | Trạng thái ban đầu |
|---|---|---|---|---|
| A01 | Kiến trúc | Launcher và điều hướng chính thực sự Native; xác định mọi WebView/Bridge còn lại | Sơ đồ luồng, danh sách Activity/Fragment/Compose route, rà soát manifest và dependency | IN_PROGRESS |
| A02 | Tính năng | Mỗi tab và nghiệp vụ cũ có màn hình/luồng Native tương đương | Feature parity matrix, ảnh/video test và kết quả thao tác | IN_PROGRESS |
| A03 | Dữ liệu | Xác định nguồn dữ liệu chuẩn; schema, DAO, transaction và migration đầy đủ | Danh sách DB/table/entity/DAO/version, migration test | IN_PROGRESS |
| A04 | Bảo toàn dữ liệu | Nâng cấp APK không mất đơn hàng, khách hàng, kho, lịch sử, cấu hình | DB fixture bản sao, so sánh số bản ghi và checksum/đối chiếu dữ liệu | BLOCKED |
| A05 | Đồng bộ | Firebase/Google Drive đăng nhập, upload, download, conflict, retry, offline | Log đã che bí mật, test hai thiết bị và phục hồi bản sao | BLOCKED |
| A06 | AI | API key lưu an toàn, gọi AI online/offline theo thiết kế, lỗi mạng có xử lý | Test key hợp lệ/sai/thiếu, không rò key trong log hoặc APK | IN_PROGRESS |
| A07 | Microphone | Một engine mic hoạt động tại một thời điểm; wake/command handoff an toàn | Log trạng thái IDLE/WAKE/COMMAND, test tranh chấp mic | BLOCKED |
| A08 | TTS/notification | Assistant và Notification Reader độc lập, đúng thứ tự, không đọc lặp | Test notification mẫu, queue TTS, nhạc đang phát | IN_PROGRESS |
| A09 | Media | Nhạc/video/YouTube, nền, media session, volume, fullscreen, PiP | Test lifecycle, nút cứng, xoay màn hình, HONOR thực tế | BLOCKED |
| A10 | Quyền Android | Xin/cấp/từ chối/thu hồi quyền và khôi phục sau reboot | Ma trận runtime permission theo Android API/ROM | IN_PROGRESS |
| A11 | Ngoại vi | Bluetooth printer, camera, contacts, location, widget, quick settings | Test trên thiết bị thật và log hệ thống | BLOCKED |
| A12 | UI/UX | Điều hướng, back, bàn phím, inset, xoay ngang, màn hình nhỏ/lớn | Bộ ảnh chuẩn và test thao tác từng màn hình | NOT_STARTED |
| A13 | Hiệu năng | Khởi động, RAM, CPU, ANR, crash, rò rỉ Activity/Service | Startup trace, memory profile, crash/ANR logs | NOT_STARTED |
| A14 | Bảo mật | Secrets, exported components, backup policy, cleartext/network config | Manifest review, secret scan, cấu hình release review | IN_PROGRESS |
| A15 | Release | Build reproducible, APK đúng package, chữ ký V2/V3 và cài nâng cấp | Workflow run, apksigner verify, install/update test | IN_PROGRESS |
| A16 | Hồi quy | Không mất chức năng cũ và không phát sinh lỗi liên tab | Regression suite có kết quả và commit SHA tương ứng | BLOCKED |

## 4. Quy tắc phối hợp với Giai đoạn 3 và 5

1. Không sửa cùng một file nguồn mà Giai đoạn 3 hoặc 5 đang sửa.
2. Không rebase, force-push, reset, cherry-pick hoặc di chuyển branch ref trong lúc chưa đối chiếu HEAD mới nhất.
3. Không commit mã nguồn nghiệp vụ trong hồ sơ 6A nếu chưa xác định rõ chủ sở hữu thay đổi.
4. Tài liệu và ma trận kiểm thử là đầu ra độc lập; khi phát hiện lỗi, ghi issue kèm đường dẫn, bằng chứng, mức độ và nhóm phụ trách trước khi sửa.
5. Khi một giai đoạn cập nhật, kiểm tra lại SHA và diff mới nhất trước khi đánh giá; không dùng snapshot cũ để kết luận.
6. Mọi kiểm thử dữ liệu phá hủy phải chạy trên bản sao DB; không thao tác DB gốc.
7. Không merge vào `main`, không đổi package, không thay cấu hình ký Release và không xuất ZIP.

## 5. Thứ tự thực hiện 6A

- 6A.1: Chốt snapshot commit và kiểm kê cấu trúc module Native/Web.
- 6A.2: Lập feature parity matrix theo từng tab và nghiệp vụ.
- 6A.3: Kiểm toán DB, migration, backup/restore và đồng bộ.
- 6A.4: Kiểm toán Firebase, Google Drive, AI/API key và bảo mật.
- 6A.5: Kiểm toán service, microphone, TTS, notification, media và quyền.
- 6A.6: Chuẩn hóa test cases, dữ liệu kiểm thử và tiêu chí pass/fail.
- 6A.7: Đối chiếu các thay đổi mới nhất từ Giai đoạn 3/5; cập nhật hồ sơ bàn giao.

Chỉ chuyển sang tích hợp/kiểm thử nghiệm thu Giai đoạn 6B khi Giai đoạn 3 và 5 đã bàn giao các thay đổi và bằng chứng cần thiết.

## 6. Nhật ký tiến độ

### Cập nhật kiểm toán dữ liệu và backup (25-12-2026)
- HEAD tham chiếu trước commit này: `f81b35fe74ece5967c40db7c03565be6567794ee`; `main` vẫn ở SHA `c9d42e2216c77ae5a2c6389e4bc275c280d33fb8`.
- Đã xác minh `Google Drive JSON backup` là snapshot chọn lọc; chi tiết key được lưu/bỏ sót và phân loại dữ liệu nằm trong `DATA_COVERAGE_AUDIT.md`.
- Đã phát hiện và vá lỗi restore thiếu `vl_classification_config`; đang chờ CI/build và kiểm thử round-trip.
- Đã sửa nhận định sai về UID snapshot: lớp `userDataScope` ánh xạ key logic của UID active nên legacy snapshot có thể đọc dữ liệu tài khoản hiện tại; cần kiểm thử race ở tài khoản đã có scope.
- Không thay schema JSON, API key, Firebase, Drive auth hoặc cấu hình ký APK.

### Khởi tạo hồ sơ
- Đã xác minh được commit tham chiếu `eacd605e749d3a3aa79831fce05d3d579747eb44`.
- Đã đọc `android/app/build.gradle`, `android/build.gradle`, `android/settings.gradle`, `android/variables.gradle`, `android/app/src/main/AndroidManifest.xml`, `MainActivity.java`, `ViLuongBridgePlugin.java`, `AudioCoordinator.java`, `AiForegroundService.java`, `package.json`.
- Đã xác nhận ứng dụng ở mốc này vẫn là kiến trúc chuyển đổi song song, chưa thể kết luận Native hoàn toàn.
- Đã tạo ma trận 16 nhóm kiểm toán/kiểm thử; các mục chưa có bằng chứng được giữ BLOCKED/IN_PROGRESS, không tự đánh dấu PASS.
- Đã xác nhận Manifest có `NativeShellActivity` không exported, launcher vẫn là `MainActivity`; ghi nhận log fullscreen trùng cần rà soát và cấu hình cleartext cần kiểm tra theo endpoint.
- Đã kiểm tra Compose shell: Overview/Sales/Web/Notifications/History có nhánh Native; Assistant/Settings và một số thao tác mở đầy đủ vẫn quay về tab Web hiện hữu. Overlay vẫn giữ Capacitor WebView/bridge.

### Kiểm toán backup/restore và sửa lỗi độc lập
- Đã rà soát `collectLocalDatabase()` và `overwriteLocalDatabase()` trong `src/services/googleDriveSync.ts` cùng các khóa được App và service thực tế sử dụng.
- Phát hiện: snapshot JSON có lưu `classification` từ `vl_classification_config`, nhưng hàm restore không ghi trường này về localStorage. Đã thêm thao tác restore đúng khóa hiện hữu; không thay schema, không thêm khóa mới.
- Đã sửa kết luận sai trong audit cũ về việc tất cả key `__vl_user__...` bị bỏ qua. `userDataScope` gỡ prefix logic cho UID đang hoạt động trước khi snapshot đọc; các key của tài khoản khác vẫn bị loại.
- Đã tạo `DATA_COVERAGE_AUDIT.md` để phân loại dữ liệu đang backup, bị bỏ qua, dữ liệu thiết bị và bí mật cần nhập lại.
- Trạng thái fix classification: ĐÃ SỬA MÃ; CHỜ Build APK/CI xác nhận. Chưa có kiểm thử runtime restore trên thiết bị.

### Ma trận parity và CI mới nhất
- Đã tạo/cập nhật `FEATURE_PARITY_MATRIX.md` theo HEAD `06f95a99a416232fe8f3f20737d027c79fe2e8ad`.
- Native Compose hiện có Assistant, Settings, History, Notifications và Invoice. Commit `06f95a9` mở rộng Sales với nhiều ảnh/video kho, năm sản xuất, bảo hành và ảnh máy trong đơn; cần kiểm thử payload, URI permissions và round-trip.
- Assistant/Settings không còn là Web fallback hoàn toàn; nhiều thao tác vẫn dùng WebView localStorage/event bridge và JS handlers, chưa phải Native-only.
- Repo chưa có test source tự động `src/test`, `androidTest`, `__tests__`, `*.test.*`, `*.spec.*`.
- Workflow #964 tại commit `9dbcd2a57e0dcaa3c8e69ac9b50c922c05428979` đã SUCCESS: Web type-check/build, Capacitor sync, 5 widget checks, signed Release APK, signature/certificate/package/version verification và artifact upload.
- Artifact #964: `vi-luong-ai-business-release-apk`, ID `17797567836`, dung lượng 77,986,473 bytes; hết hạn 2027-01-23. Run #965 tại HEAD `06f95a9` đang chạy khi rà soát, chưa kết luận. CI xanh không thay thế test HONOR hoặc parity.

### Bảo mật API keys (25-12-2026)
- Đã phát hiện bản sao API Key Manager được ghi vào localStorage và Capacitor Preferences dù có Native AES/GCM vault; service keys cũng ghi vào hai store này.
- Native vault fallback ghi plaintext vào SharedPreferences khi AES-GCM thất bại nhưng vẫn trả saved=true/encrypted=false. Phân loại HIGH; chi tiết trong `DATA_COVERAGE_AUDIT.md`.
- Chưa sửa bridge/settings vì các file liên quan có thể đang được Giai đoạn 3/5 xử lý; cần xử lý theo migration có read-back verify và không fallback plaintext.

### Tái xác minh toàn vẹn Room import (25-12-2026)
- Đọc lại bản mới của `NativeDataMigrationPlugin.java` và `NativeMigrationDao.java`: ID duplicate vẫn chưa bị chặn trước insert; `@Insert(REPLACE)` có thể làm co dữ liệu trong khi migration state vẫn set `verified=true` theo input counts.
- Phân loại CRITICAL DATA INTEGRITY; ghi bằng chứng và test bắt buộc trong `AUDIT_SNAPSHOT_f89e975.md`. Chưa sửa file lõi vì Giai đoạn 3 đang sở hữu migration/Room.

### Restore Native Settings — phát hiện bổ sung
- Native Settings import dùng `settings:restoreBackup` trong App.tsx, gọi `handleApplyFullRestoreSnapshot()` sau khi sync ba bảng Room. Handler hiện chưa restore `classification` và `clearedHabitKeys`; bản vá trong `overwriteLocalDatabase()` chỉ áp dụng GoogleLoginRestoreModal path. Chi tiết ở `DATA_COVERAGE_AUDIT.md`.
- Chưa sửa App.tsx vì Giai đoạn 3 đang sở hữu luồng Native Settings/backup.

### Kiểm toán ranh giới bảo mật và Android Auto Backup (25-12-2026)
- Đã thêm `SECURITY_BOUNDARY_AUDIT_2026-12-25.md` với 4 findings P1/HIGH: global cleartext HTTP; Auto Backup không có rules; rủi ro Keystore key không portable cùng Room ciphertext; summary PII plaintext trong Room.
- Android Auto Backup mặc định bao gồm SharedPreferences, databasePath và external app files. Pre-Room DB ZIP được ghi vào external app files; API-key vault có fallback plaintext khi AES-GCM fail.
- Native Google Drive transport là positive control: HTTPS host/path allowlist và không auto-follow redirect.
- Không sửa Manifest, network config, entity, backup plugin, vault hoặc token transport do nguy cơ xung đột Giai đoạn 3/5.

### Bộ test nghiệm thu chuẩn hóa (25-12-2026)
- Đã tạo ACCEPTANCE_TEST_PLAN_2026-12-25.md với 74 ca kiểm thử migration/data integrity, backup/restore, voice/intent, notifications, contacts/inventory, invoice/print, widgets, security và Release.
- Tất cả ca được đánh dấu NOT RUN/BLOCKED trừ phần CI đã đạt; đây là kế hoạch chạy sau khi Giai đoạn 3/5 bàn giao, không phải kết quả test giả lập.

### Việc tiếp theo
- Run #970 tại HEAD 89e973d đang in progress ở bước Release compile; run #971 tại commit tài liệu df0597f cũng đang in progress. Các bước type-check, Web build, Capacitor sync, 5 widget checks, wrapper và signing prep đều SUCCESS.
- Test round-trip JSON backup/restore qua cả Native Settings và GoogleLoginRestoreModal; kiểm tra classification/clearedHabitKeys và A/B UID trên bản sao.
- Đọc HEAD mới nhất sau commit Giai đoạn 3; chuyển findings đúng chủ sở hữu, không sửa đè file đang chạy.
- Kiểm kê toàn bộ source tree và từng tab; không suy luận tính năng đã xong chỉ từ tên file hoặc dependency.
- Đọc schema/migration và xác minh nguồn dữ liệu thực tế.
- Bổ sung kết quả, file/đường dẫn và commit SHA cho từng mục trong ma trận.
- Kiểm thử round-trip Google Drive JSON backup/restore, đặc biệt classification và dữ liệu thiếu/optional trên bản sao.
- Xử lý các mục backup đang bị bỏ sót sau khi chốt rõ chính sách cho dữ liệu nhạy cảm, tạm thời và thiết bị.

## 7. Mẫu bàn giao cho chat mới

Yêu cầu tiếp tục:
“Tiếp tục Giai đoạn 6A VĨ LƯƠNG BUSINESS từ `docs/native-migration/phase-6a/PHASE_6A_MASTER.md` trên repo `tranviluong8800/1-update-`, nhánh `fix/video-player`. Đọc HEAD và diff mới nhất trước; giữ nguyên main; không merge; không thay package/cấu hình ký/Firebase/Drive/API key/dữ liệu; không xuất ZIP. Cập nhật tiến độ và bằng chứng vào chính hồ sơ này, không làm lại các mục đã PASS nếu bằng chứng và commit vẫn còn hiệu lực.”

---
Tài liệu này là hồ sơ điều phối sống. Mỗi lần tiếp tục phải cập nhật SHA tham chiếu, ngày kiểm tra, bằng chứng và trạng thái; không được coi trạng thái khởi tạo là kết quả nghiệm thu cuối cùng.


### Exported assistant intent surface (25-12-2026)
- Phát hiện SEC-INTENT-01 P1: MainActivity exported=true, nhận ACTION_ASSIST/ACTION_VOICE_COMMAND; đọc `vl_pending_voice_command` và chuyển qua Native bridge → App.tsx → TabAssistant.handleSend().
- Source hiện không kiểm tra caller UID/package hoặc xác minh default assistant role trước khi nhận text command. Android docs xác nhận exported component có thể được app khác gọi; intent-filter không bảo vệ explicit intent.
- Finding và test companion APK được ghi ở `SECURITY_BOUNDARY_AUDIT_2026-12-25.md`. Chưa sửa MainActivity/bridge vì Giai đoạn 3 đang sở hữu các file này.


### Kiểm toán quyền Android và side effects (25-12-2026)
- Đã tạo `PERMISSION_SCOPE_AUDIT_2026-12-25.md`; xác minh các nhóm mic, notification listener, overlay, battery, location, contacts/call/SMS, camera, Bluetooth, packages và storage.
- `contactsSms` alias nhóm READ_CONTACTS + CALL_PHONE + SEND_SMS; direct call chọn ACTION_CALL khi CALL_PHONE cấp. Native `sendSms()` có SmsManager nhưng chưa tìm thấy frontend call site trong App.tsx/TabAssistant/bridge wrapper đã kiểm tra.
- Các VoiceInteraction/Recognition/NotificationListener/Quick Settings services exported có bind permission. MainActivity exported ACTION_ASSIST/VOICE_COMMAND chưa xác thực caller, xem SEC-INTENT-01.
- Không sửa Manifest/permissions/bridge/MainActivity; phần này chờ Giai đoạn 3/5 bàn giao.


### Cập nhật sau commit Giai đoạn 3 — 89e973d (25-12-2026)
- NativeSalesScreens.kt thêm thao tác khách hàng: Gọi qua ACTION_DIAL, Zalo, bản đồ và mở system Contact Editor ACTION_INSERT; đây là action do người dùng hoàn tất, không phải app tự ghi danh bạ.
- Đã cập nhật FEATURE_PARITY_MATRIX.md và PERMISSION_SCOPE_AUDIT_2026-12-25.md; cần test behavior khi CALL_PHONE/WRITE_CONTACTS denied và quay lại từ app hệ thống.
- Đã ghi SEC-LOG-01 P2: queueYouTubeUntilUnlock() lưu media query trong vl_pending_media_unlock SharedPreferences và Logcat; cần redaction/expiry/exclusion policy.
- HEAD đối chiếu mới: 89e973dbd2e57de84f4b5f3661203c3a3693ce1e; run #970 còn in progress khi cập nhật. Không sửa source Giai đoạn 3.


### Xác minh trạng thái Giai đoạn 3 (25-12-2026)
- Đọc docs/native-ui/PHASE3_STATUS.md tại blob ad4d9b35fd9317eb980ddb0e93d281de68106d18: Giai đoạn 3 ghi rõ vẫn đang thực hiện, chưa nghiệm thu; còn các trường nghiệp vụ đơn/kho, Room sync/restore, settings, quyền nền và test HONOR.
- HEAD Giai đoạn 3 tại lần đọc: 89e973dbd2e57de84f4b5f3661203c3a3693ce1e. Commit này thêm action khách hàng ACTION_DIAL/ACTION_INSERT/Zalo/geo; 6A đã cập nhật parity và permission audit.
- Run #970 cho commit Giai đoạn 3 và run #971 cho tài liệu 6A đều đang in progress ở bước Clean & Build signed Release APK. Chưa được ghi PASS cho Release của HEAD mới nhất.
- Mọi commit 6A sau mốc này chỉ sửa file trong docs/native-migration/phase-6a; không sửa source Giai đoạn 3/5. Main vẫn nguyên SHA c9d42e2216c77ae5a2c6389e4bc275c280d33fb8.



### Boot receiver export surface (25-12-2026)
- SEC-BOOT-01 P2 potential: BootCompletedReceiver exported=true, no receiver permission, accepts non-standard QUICKBOOT_POWERON and does not check caller. That branch may attempt to start AiForegroundService when background assistant/lockscreen or notification access preferences are active.
- Not classified as a confirmed exploit: need test explicit broadcast from companion APK on HONOR and Android versions, including background FGS restrictions. Standard BOOT_COMPLETED/LOCKED_BOOT_COMPLETED/MY_PACKAGE_REPLACED are system-protected; WidgetActionReceiver remains exported=false.
- Evidence/test matrix in SECURITY_BOUNDARY_AUDIT_2026-12-25.md and PERMISSION_SCOPE_AUDIT_2026-12-25.md. No source edits.


### Trạng thái ma trận A01–A16 tại HEAD tài liệu 61ec471 (25-12-2026)

- A01/A02/A03: static architecture, parity and Room inspection are in progress; Native UI exists but remains hybrid, not Native-only.
- A04/A05: blocked pending backup/restore and multi-account/device integration tests on synthetic DB copies.
- A06: security audit has confirmed plaintext API-key copies and plaintext vault fallback; secure-key migration is not verified.
- A07/A08: Voice Stop/Cancel and Native Notification → Assistant Work separation remain open; no HONOR runtime test.
- A09: media lifecycle and Phase 5 ownership; don't alter its source.
- A10: permission source inventory documented; runtime grant/revoke test remains pending.
- A11: printer, Bluetooth, contact and widgets require physical-device tests.
- A12/A13: full layout/performance profiling has not been run in 6A.
- A14: cleartext HTTP, Android Auto Backup, Keystore restore, exported assistant Intent and transient query logging findings are open.
- A15: Release CI #970 at source commit 89e973d passed type-check, Web build, Capacitor sync, widget checks, signed Release, signature/package/version validation and artifact upload. Install/upgrade and HONOR tests are still pending.
- A16: full regression remains blocked until Giai đoạn 3/5 hand off.


### Widget inventory correction (25-12-2026)
- Manifest chỉ đăng ký năm AppWidgetProvider thực tế; FlipClockWeatherWidgetProvider.java và flip_clock_weather_widget_info.xml tồn tại nhưng không có receiver entry. Đã sửa runtime audit và acceptance plan để không tính FlipClock là widget thứ sáu đang hoạt động.
- WIDGET-01: năm provider thật cùng gọi cancel, routine chỉ đếm provider WeatherCalendar; gỡ provider chính có thể hủy alarm khi bốn provider phụ vẫn còn.
- WIDGET-02: mỗi provider onUpdate gọi refreshWeather toàn cục, refreshAll cập nhật mọi provider đã đăng ký; runtime counter vẫn cần thiết.
- WIDGET-03 P2: FlipClock implementation chưa register; cần product decision, không tự thêm Manifest trong 6A.

### Google Contacts sync từ Native Customer profile (25-12-2026)
- Source commit `fd22743f0dc50a8435c3f0bd18970cecd8bf0055` nối nút Google Contacts trong hồ sơ khách vào People API đã có.
- Luồng dùng OAuth scope `contacts`: tìm theo số đã chuẩn hóa; nếu tồn tại thì giữ nguyên; nếu chưa có mới tạo contact. Khác với ACTION_INSERT system contact editor và không dùng Android WRITE_CONTACTS.
- Commit `412a0e6c896489018b732b66703e241d36252ea7` sửa regex chuẩn hóa số điện thoại trước duplicate check; cần test 0xxx/84/+84/0084 và ký tự phân cách.
- Đã thêm SEC-CONTACTS-01, SEC-PACKAGE-01, SA-09 và SE-09; kế hoạch nghiệm thu có 74 ca.
- Latest source HEAD `fd22743f0dc50a8435c3f0bd18970cecd8bf0055`; run #986 đang build Release. CI #982 đã SUCCESS ở commit fd227; runtime/HONOR chưa kiểm thử.
- No source changes by Giai đoạn 6A.