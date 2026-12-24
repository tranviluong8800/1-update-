# Giai đoạn 6A — Kiểm toán độc lập theo HEAD mới nhất

Ngày kiểm tra: 2026-12-25 (UTC+7)  
Repository: `tranviluong8800/1-update-`  
Nhánh: `fix/video-player`  
HEAD tại lúc kiểm tra: `f89e9759089536e46369983087b94598a54233ff`  
Main đã đối chiếu: `c9d42e2216c77ae5a2c6389e4bc275c280d33fb8` (không thay đổi trong lượt kiểm tra).

> Phạm vi: chỉ kiểm toán độc lập Giai đoạn 6A. Không chỉnh các file mã nguồn nghiệp vụ đang được các giai đoạn khác xử lý. Không đổi nhánh, không merge, không reset/rebase/force-push, không đổi package/cấu hình ký/Firebase/Drive/API key/dữ liệu. Không xuất ZIP.

## 1. Tình trạng workflow tại thời điểm kiểm tra

| Run | Commit | Trạng thái | Bước đang chạy khi kiểm tra |
|---|---|---|---|
| #899 | `b7f671e219922dce0a03405baadf091d1a1afae3` | in_progress | Sync Capacitor Android project & verify latest assets |
| #901 | `f89e9759089536e46369983087b94598a54233ff` | in_progress | Cache Gradle packages |

Hai run chưa có conclusion. Không được ghi nhận APK Release thành công, chữ ký V2/V3 đạt hoặc cài đặt nâng cấp đạt khi chưa có kết quả cuối.

## 2. Kết quả kiểm toán dữ liệu Native/Room

### 2.1 Thành phần đã xác nhận

- Room database hiện khai báo version 2, gồm `native_records`, `native_staging_records`, ba bảng nghiệp vụ `native_orders`, `native_customers`, `native_inventory` và `native_migration_state`.
- Payload nghiệp vụ được mã hóa AES/GCM/NoPadding bằng Android Keystore; dữ liệu được phân vùng theo UID.
- Luồng snapshot legacy chia dữ liệu thành chunk 12.000 ký tự, gom bridge batch khoảng 48 KB, giải mã/ghép lại ở Native, kiểm tra chunk thiếu/trùng và checksum trước khi thay snapshot theo transaction.
- TypeScript đọc lại snapshot và so sánh từng key/value với dữ liệu WebView; sau đó kiểm tra trạng thái verified.
- `NativeSalesRepository.persist()` ghi ba bảng nghiệp vụ và ba raw snapshot trong một Room transaction.
- `MainActivity.onCreate()` gọi `NativeDatabaseBackupPlugin.captureBeforeRoomOpen()` trước `super.onCreate()`.

### 2.2 Lỗi toàn vẹn dữ liệu cần sửa — mức nghiêm trọng cao

Đường dẫn: `android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java`

Các phương thức `parseOrders()`, `parseCustomers()`, `parseInventory()` chỉ bắt buộc ID không rỗng; chưa từ chối ID trùng trong cùng danh sách.

DAO dùng `@Insert(onConflict = OnConflictStrategy.REPLACE)`. Vì vậy, hai bản ghi có cùng ID có thể bị ghi đè trong bảng nghiệp vụ.

Trong `finishSnapshot()`:
- `state.orderCount/customerCount/inventoryCount` được gán từ kích thước danh sách parse trong bộ nhớ.
- `state.verified = true` được gán trước transaction ghi DB.
- Chưa có bước đọc lại ba bảng nghiệp vụ và so sánh số hàng thực lưu với số hàng đầu vào sau transaction.
- `readLegacySnapshot()` xác minh raw records/checksum; việc đó không chứng minh ba bảng nghiệp vụ không bị mất hàng do ID trùng.

Trong `syncLocalStorageToRoom()`:
- Dữ liệu cũng được parse thành danh sách rồi insert với REPLACE.
- Response trả số lượng từ danh sách đầu vào, chưa xác minh số hàng thực lưu trong DAO.

**Kết luận:** Có đường đi khiến snapshot raw/checksum vẫn khớp nhưng bảng nghiệp vụ Native thiếu bản ghi do ID trùng. Không được coi cờ `verified` hiện tại là bằng chứng đầy đủ cho feature tables nếu chưa bổ sung kiểm tra ID trùng và đối chiếu số hàng sau ghi.

**Bản sửa đề xuất khi file được bàn giao an toàn:**
1. Kiểm tra ID trùng trong từng mảng orders/customers/inventory trước mọi transaction; nếu trùng thì reject và giữ nguyên snapshot Room đã xác nhận.
2. Không đặt `verified=true` trước khi ghi và đọc lại dữ liệu thành công.
3. Sau transaction, query `countOrders/countCustomers/countInventory` và so sánh với số hàng đầu vào; kiểm tra thêm ID duy nhất và payload đọc lại.
4. Chỉ lưu trạng thái verified sau khi các phép đối chiếu đạt; nếu không đạt, báo lỗi rõ và không tuyên bố migration thành công.
5. Áp dụng cùng quy tắc cho `syncLocalStorageToRoom`; không chỉ sửa riêng luồng migration lần đầu.

Trạng thái: `OPEN / CHƯA SỬA`. File này thuộc vùng dữ liệu/migration có thể liên quan Giai đoạn 3; không tự ý sửa trong lúc các chat kia còn hoạt động.

## 3. Phân biệt hai loại bản sao lưu

### 3.1 Native DB pre-Room backup

`NativeDatabaseBackupPlugin` sao chép file `viluong_business_native.db` cùng WAL/SHM/journal nếu tồn tại, hash trước/sau khi copy, mở bản sao ở chế độ read-only để đọc schema/table list rồi đóng gói ZIP.

Nó chỉ sao lưu database Native đã tồn tại tại thời điểm khởi động. Nó **không** đọc hoặc sao lưu toàn bộ `localStorage` của Capacitor WebView. Vì vậy, không được dùng thành công của chức năng này để kết luận dữ liệu WebView cũ đã được backup.

### 3.2 Legacy WebView snapshot

`src/services/nativeDataMigration.ts` mới là luồng copy localStorage theo UID sang Room. Nó bỏ qua global identity/token/config keys theo danh sách loại trừ và xác minh các key được copy.

Cần tiếp tục kiểm tra:
- Toàn bộ key bị loại trừ có đúng là dữ liệu định danh/runtime không.
- **Đã xác minh và sửa kết luận trước:** `src/main.tsx` cài `installUserScopedStorage()` trước khi render React. Khi `activateUserDataScope(uid)` đã chạy, `Storage.key()` trả lại tên logic của khóa thuộc UID hiện tại và `getItem()` tự ánh xạ về namespace đó. `googleAuth.activateAccountScope(uid)` kích hoạt scope trước khi gọi `snapshotLegacyStorageToNative(uid)`. Vì vậy, snapshot **có thể đọc dữ liệu của UID đang hoạt động**; điều kiện `key.startsWith('__vl_user__')` chỉ loại namespace vật lý không thuộc scope hiện tại. Không được kết luận rằng toàn bộ dữ liệu user-scoped bị bỏ qua.
- Với tài khoản đã có scope, `activateAccountScope()` chạy snapshot ở nền và không chờ hoàn tất; cần kiểm thử trạng thái đang snapshot/failed và bảo đảm Native Shell không dùng các vùng dữ liệu phụ trước khi snapshot cần thiết hoàn tất.
- Cần test đổi UID liên tiếp, đăng xuất, đăng nhập tài khoản khác và phục hồi sau snapshot lỗi để chứng minh không trộn dữ liệu giữa các tài khoản.

### 3.3 Google Drive backup hiện tại

`collectLocalDatabase()` trong `src/services/googleDriveSync.ts` chỉ serialize các trường snapshot hiện khai báo: đơn hàng, khách hàng, kho, cài đặt, tài khoản ngân hàng, monitored apps, notifications, chat, learned habits, cleared habit keys, calendar reminders và classification.

Các key ứng dụng khác đã được kiểm kê trong lộ trình migration nhưng chưa thấy nằm trong snapshot này, ví dụ notification logs, pending sync, weather snapshot, API/service keys, error history, inquiry/proactive notifications, media volume, order draft, Web saved pages/history, location/GPS, printer settings và invoice settings.

Không đổi schema backup cũ trong lượt kiểm toán. Đây là hạng mục cần kiểm thử tương thích backup/restore và xác định chính sách bảo toàn các key còn thiếu.

## 4. Mức độ Native UI xác nhận tại HEAD kiểm toán

- Native Compose shell có nhánh Overview, Sales, Web, Notifications và History.
- Sales gọi các màn hình tạo đơn, khách hàng và kho; repository CRUD dùng Room.
- Assistant và Settings trong `ViluongNativeShell.kt` vẫn gọi `NativeShellActivity.openMainAppTab()` để quay về tab của ứng dụng Capacitor/React.
- History có Native screen nhưng vẫn có đường mở quản lý lịch sử đầy đủ của ứng dụng hiện tại.
- Notification screen cũng có đường quay về phần quản lý hiện hữu.
- Native Web là giao diện Compose bọc `EmbeddedBrowserManager`, không đồng nghĩa website bên trong đã thành màn hình Native.

Kết luận: chưa có bằng chứng feature parity đầy đủ; chưa đủ điều kiện chuyển launcher hoặc gỡ Capacitor.

## 5. Điểm kỹ thuật bổ sung cần giữ trong danh sách

- `MainActivity.setImmersiveVideoMode()` hiện có hai lệnh log liên tiếp với cùng nội dung fullscreen/insets. Đây là log trùng, chưa chứng minh lỗi runtime; không chỉnh vì file này có thể nằm trong luồng sửa video hiện tại.
- `MainActivity` vẫn là `BridgeActivity` launcher. Native shell là overlay song song.
- Manifest khai báo nhiều quyền; chưa có bằng chứng runtime grant/revoke và hành vi HONOR thật cho từng quyền.
- Không có kiểm thử thiết bị HONOR trong lượt kiểm toán này.

## 6. Phạm vi an toàn trong khi ba chat khác đang chạy

Không sửa các file đang có khả năng giao thoa: `NativeDataMigrationPlugin.java`, `NativeSalesRepository.java`, `NativeSalesScreens.kt`, `ViluongNativeShell.kt`, `MainActivity.java`, các file media/audio và workflow build. Chỉ tiếp tục đọc/đối chiếu nguồn, trạng thái workflow và bổ sung hồ sơ 6A ở file riêng.

## 7. Điều kiện đóng các phát hiện

- Data migration: test fixture có ID trùng, ID rỗng, mảng rỗng, payload hỏng, lỗi giữa chừng; chứng minh snapshot đã xác nhận không bị thay thế khi fail.
- Backup: test phân biệt rõ Native DB pre-Room, WebView legacy snapshot và Google Drive JSON backup.
- UI: có bảng parity theo từng thao tác CRUD/điều hướng cho mọi tab.
- Release: workflow xanh, xác minh chữ ký APK, package/version và cài nâng cấp.
- Device: test trực tiếp trên HONOR; không suy ra từ emulator hoặc CI.

Trạng thái tổng: `6A ĐANG KIỂM TOÁN — CHƯA NGHIỆM THU`.


## 8. Tái xác minh lỗi toàn vẹn khi import Room — 25-12-2026

Đã đọc lại bản hiện hành `NativeDataMigrationPlugin.java` (blob SHA `d84f90da488ec80b3817964df5f78f71b624071a`) cùng `NativeMigrationDao.java`.

- `parseOrders()`, `parseCustomers()`, `parseInventory()` chỉ từ chối ID rỗng; chưa kiểm tra ID trùng trong cùng một mảng.
- `NativeMigrationDao` vẫn dùng `@Insert(onConflict = REPLACE)` cho các bảng Orders/Customers/Inventory.
- `finishSnapshot()` tính `state.orderCount/customerCount/inventoryCount` từ kích thước danh sách đã parse trước khi insert. Sau transaction không đọc lại `dao.countOrders/countCustomers/countInventory` để so sánh với số bản ghi kỳ vọng.
- Vì vậy, hai object cùng UID và cùng ID có thể bị Room REPLACE thành một dòng, trong khi state vẫn báo số lượng theo danh sách đầu vào và `verified=true`. Raw record payload/checksum vẫn bảo toàn JSON gốc nên việc đọc lại raw snapshot không phát hiện được số dòng business bị co lại.
- `syncLocalStorageToRoom()` cũng dùng `insertOrders/Customers/Inventory` với REPLACE và trả số lượng list input, chưa read-back count để xác minh.

**Mức độ:** CRITICAL DATA INTEGRITY — chưa được đánh dấu PASS.

**Không sửa trong lượt này:** `NativeDataMigrationPlugin.java`, `NativeMigrationDao.java`, `NativeSalesRepository.java` là phần lõi Giai đoạn 3 đang chuyển đổi Room; tránh ghi đè hoặc tạo race với chat đang làm Giai đoạn 3.

**Bộ test cần bắt buộc thêm ở Giai đoạn 3/6B:**
1. Hai đơn có cùng ID, hai khách cùng ID, hai inventory item cùng ID — mỗi test phải fail trước khi transaction publish snapshot.
2. ID rỗng, ID chỉ có whitespace, array malformed, item không phải object.
3. Inject lỗi sau khi parse và trước/sau insert; verify dữ liệu Room cũ và state verified cũ không bị xóa dở.
4. Sau transaction, so sánh `dao.countOrders/customers/inventory(uid)` với số ID duy nhất đã xác thực; không chỉ so với array input.
5. Kiểm tra snapshot state không thể báo verified nếu bất kỳ bảng nào thiếu dòng hoặc staging còn tồn.
6. Kiểm thử cùng ID nhưng thuộc UID khác: không xung đột do PK composite UID + ID.

Trạng thái hiện tại: **OPEN / BLOCKED BY PHASE 3 OWNERSHIP**. Chuyển sang fix chỉ sau khi Giai đoạn 3 bàn giao hoặc xác nhận file không còn đang được sửa.


## 9. Tái xác minh tại HEAD 06f95a9 — 25-12-2026

HEAD: `06f95a99a416232fe8f3f20737d027c79fe2e8ad`. Commit mới kể từ CI #964 chỉ sửa `NativeSalesScreens.kt` và `docs/native-ui/PHASE3_STATUS.md`; các file NotificationReaderService, App.tsx, RecognitionService, AudioCoordinator, widget providers và NativeDataMigrationPlugin không đổi trong commit này.

### Tác động của Native UI mới
- Assistant/Settings Compose; History/Notifications Compose actions; Invoice Compose đã có. Native Inventory vừa thêm nhiều ảnh, video URI, năm sản xuất, bảo hành; đơn giữ productImage/customerId.
- Assistant vẫn đọc chat từ WebView localStorage và gửi lệnh qua `emitNativeVoiceCommand`; nhiều Settings/history/invoice actions vẫn dispatch về App.tsx. Đây là Native UI trên kiến trúc hybrid, không phải Native-only.
- Native inventory photo/video chưa có test URI persistence/reboot/backup restore; cần test trên HONOR.

### NOTIF-01 — còn đúng
Native NotificationReaderService chỉ log/đọc/emit event, nhưng App.tsx `handleIncomingNotification()` vẫn gọi `analyzeNotificationForProactivePrompt()` mà không có guard loại trừ `source === 'native'`. Event native vì vậy có thể tiếp tục khởi phát proactive prompt/voice suggestion trong JS. **CONFIRMED STATIC PATH / OPEN P1**.

### VOICE-01 — còn đúng
`ViLuongRecognitionService.onStopListening()` và `onCancel()` vẫn gọi `AudioCoordinator.stopCommandRecognition()`; chưa thấy tách StopListening khỏi Cancel. **OPEN P1**, cần xác minh callback trên HONOR.

### WIDGET-01/02 — còn đúng/open
`WeatherCalendarWidgetProvider.cancelWeatherRefreshIfNoWidgets()` vẫn chỉ đếm provider chính, trong khi 5 provider phụ cũng gọi hàm đó ở `onDisabled()`. **CONFIRMED P2**.
Redraw trùng vẫn OPEN cho tới khi đo được số lần `updateAppWidget` thực tế; CI widget check không thay runtime trace.

### CI/Runtime
- Run #964 tại commit 9dbcd2a SUCCESS, signed Release, signature/package/version verify và artifact upload.
- Run #965 tại HEAD 06f95a9 đang chạy khi audit được cập nhật; chưa kết luận.
- Repo chưa có test source tự động và chưa có bằng chứng test HONOR ở lượt này.

Phối hợp: không sửa App.tsx, NotificationReaderService, RecognitionService, AudioCoordinator, widget provider hay Room migration; tiếp tục chuyển finding cho Giai đoạn 3/5.
