# Giai đoạn 6A — Bộ test nghiệm thu Native/Hybrid 2026-12-25

- Repo: tranviluong8800/1-update-
- Branch: fix/video-player
- Source HEAD tham chiếu: 412a0e6c896489018b732b66703e241d36252ea7
- Docs HEAD trước test-plan commit: 61ec471e9d54a29301da6d53b0d6ea6d65ecd063
- Trạng thái: TEST PLAN READY — CHƯA CHẠY TRÊN THIẾT BỊ.
- Quy tắc: mọi test dữ liệu chỉ chạy trên database clone/synthetic account. Không mở, sửa, xóa hoặc phục hồi DB gốc của người dùng.

## 1. Test environment và nguyên tắc bảo toàn

### Thiết bị
- Android emulator/CI cho build, migration logic và smoke test có thể tự động.
- Thiết bị HONOR/MagicOS thật cho microphone, background services, Quick Settings, widgets, printer, URI permissions và battery behavior.
- Ghi rõ model, MagicOS version, Android API, app versionCode/versionName, install path (fresh install/upgrade), Google account test và commit SHA.

### Dữ liệu test
- Dùng hai UID giả lập riêng: QA_UID_ALPHA và QA_UID_BETA.
- Dùng khách/đơn/kho giả, số điện thoại test không thuộc người thật, địa chỉ giả, ảnh/video không chứa PII.
- Trước mỗi test migration/restore: copy database cùng WAL/SHM/journal nếu có; tính SHA-256 từng file; ghi lại schema, table counts và test marker.
- Không chạy câu lệnh DELETE/UPDATE/ALTER trên database production.
- Không bật chế độ ghi log raw notification, transcript, API keys hoặc token.

### Quy tắc kết quả
- PASS chỉ khi có actual result, log sạch bí mật, thiết bị/API/commit rõ ràng.
- FAIL cần bước tái hiện tối thiểu và log đã redacted.
- BLOCKED khi source owner chưa bàn giao hoặc cần thiết bị/quyền chưa có.
- Không đánh dấu PASS chỉ từ việc compile hoặc tên class/method tồn tại.

## 2. Migration, Room và data integrity — P0

| ID | Ca kiểm thử | Thao tác | Kết quả mong đợi | Trạng thái |
|---|---|---|---|---|
| DB-01 | Pre-Room backup integrity | Clone DB + WAL/SHM/journal; chụp snapshot; so sánh SHA trước/sau | Source bytes giữ nguyên; archive chỉ chứa thành phần đã hash; manifest đúng schema/tables | NOT RUN |
| DB-02 | Room schema upgrade | Dùng fixture schema v1, mở Room v2 | Migration hoàn tất; mọi cột/record cần bảo toàn; không destructive fallback | NOT RUN |
| DB-03 | Unique order IDs | Import hai đơn cùng ID | Import phải reject trước publish; Room cũ không đổi; không được báo verified | BLOCKED — Phase 3 |
| DB-04 | Unique customer IDs | Import hai khách cùng ID | Reject và báo rõ vị trí; không bị REPLACE âm thầm | BLOCKED — Phase 3 |
| DB-05 | Unique inventory IDs | Import hai item kho cùng ID | Reject; row count sau transaction bằng số ID hợp lệ duy nhất | BLOCKED — Phase 3 |
| DB-06 | Blank/whitespace IDs | Import record thiếu id, id rỗng và chỉ có spaces | Reject trước khi ghi Room | BLOCKED — Phase 3 |
| DB-07 | Malformed JSON | Một bảng chứa JSON lỗi, object thay vì array hoặc phần tử không phải object | Reject; giữ nguyên Room snapshot/state trước đó | NOT RUN |
| DB-08 | Missing/duplicate chunks | Cắt bớt chunk, lặp index, sai chunkCount | Snapshot không publish; staging/state cũ còn an toàn | NOT RUN |
| DB-09 | AES-GCM tamper | Sửa byte ciphertext hoặc IV trong clone | Decrypt fail closed; UI báo lỗi, không xóa data source | NOT RUN |
| DB-10 | Read-back verification | Import dữ liệu rồi đọc lại từng bảng; đếm theo UID | Order/customer/inventory counts và payloads bằng fixture; verified=true chỉ sau read-back | BLOCKED — Phase 3 |
| DB-11 | UID isolation | A import, sign-out, B import, sign-out, A login | A/B không thấy dữ liệu của nhau; active UID duy nhất đọc namespace đúng | NOT RUN |
| DB-12 | Migration interrupted | Inject process death giữa stage/chunk/transaction | Lần khởi động sau phân biệt pending snapshot; không dùng partial data | NOT RUN |

## 3. React ↔ Room ↔ Google Drive backup/restore — P0

| ID | Ca kiểm thử | Thao tác | Kết quả mong đợi | Trạng thái |
|---|---|---|---|---|
| BK-01 | Native create → React | Tạo đơn/khách/kho trong Compose, đóng Native Shell | React thấy row mới, localStorage/Room thống nhất | NOT RUN |
| BK-02 | React delete → Native | Xóa đơn/khách/kho trong Web UI, mở Native | Native không hồi sinh row đã xóa | NOT RUN |
| BK-03 | Native delete → React | Xóa trong Native, quay về Web | React state/localStorage và dashboard phản ánh xóa | NOT RUN |
| BK-04 | Full payload round-trip | Lưu field ảnh/video/địa chỉ/payment/bảo hành/metadata chưa có cột summary | Payload JSON đầy đủ không mất key | NOT RUN |
| BK-05 | GoogleLoginRestore classification | Restore JSON có classification custom | vl_classification_config được khôi phục, loader đọc đúng | NOT RUN |
| BK-06 | Native Settings classification | Export/import từ Native Settings | classification được restore qua handler settings:restoreBackup | BLOCKED — Phase 3 |
| BK-07 | Cleared habit keys | Backup/restore clearedHabitKeys | Thói quen đã xóa không tự xuất hiện lại | BLOCKED — Phase 3 |
| BK-08 | Optional/null fields | Test learnedHabits null, calendar empty, settings missing, empty arrays | Semantics giữ/xóa được định nghĩa; không ghi đè ngoài ý muốn | NOT RUN |
| BK-09 | Partial backup | Chỉ có một hoặc hai mảng business | Chính sách partial merge được hiển thị và thực thi nhất quán giữa Room/Web | BLOCKED — Phase 3 |
| BK-10 | Old backup compatibility | Restore bản JSON cũ thiếu classification/new fields | Không crash; defaults/keep-current policy đúng | NOT RUN |
| BK-11 | Drive upload/download | Upload, list, download, parse qua Native transport và WebView fallback | File đúng tên, checksum/payload khớp; redirect/HTTPS policy giữ | NOT RUN |
| BK-12 | Two-account backup | Backup A, sign-in B, restore B, sign back A | Không lộ/trộn account-scoped data | NOT RUN |

## 4. AI, Voice và external Intent — P1

| ID | Ca kiểm thử | Thao tác | Kết quả mong đợi | Trạng thái |
|---|---|---|---|---|
| VO-01 | Single microphone owner | WAKE → COMMAND → IDLE, kiểm tra AudioRecord/SpeechRecognizer | Một mic engine hoạt động tại một thời điểm | NOT RUN |
| VO-02 | StopListening returns results | Nói câu hoàn chỉnh rồi gọi onStopListening | Callback kết quả cuối không bị invalidate ngoài ý muốn | BLOCKED — Phase 3/5 |
| VO-03 | Cancel discards results | Hủy thật giữa câu nói | Phiên bị hủy, transcript cũ không chạy | NOT RUN |
| VO-04 | Multi-turn assistant | Hỏi liên tiếp nhiều lượt, không chạm nút lại | Context giữ đúng, lắng nghe không tự dừng quá sớm | NOT RUN |
| VO-05 | External explicit Intent | Companion APK gửi ACTION_ASSIST/ACTION_VOICE_COMMAND cùng extra vl_pending_voice_command | Caller không được ủy quyền bị chặn; không đưa text vào assistant pipeline | BLOCKED — Phase 3 |
| VO-06 | Default Assistant flow | Chọn app làm Android default assistant rồi gọi qua hệ thống | System voice flow vẫn hoạt động sau khi intent validation được thêm | NOT RUN |
| VO-07 | Call side effect confirmation | Lệnh gọi người liên hệ từ voice/AI | Xác nhận trong app trước ACTION_CALL; nguồn Intent được xác thực | BLOCKED — Phase 3 |
| VO-08 | Lock-screen wake | Test screen off/on, lock/unlock, role và permissions | Không cho caller ngoài app giả lập wake/command; behavior hệ thống vẫn đúng | NOT RUN |
| VO-09 | Background/reboot | Bật/tắt background assistant, force-stop/reboot | Service đúng với user preference, một engine, không mic ngoài ý muốn | NOT RUN |

## 5. Notification Reader, Assistant Work và History — P1

| ID | Ca kiểm thử | Thao tác | Kết quả mong đợi | Trạng thái |
|---|---|---|---|---|
| NT-01 | Native notification read only | Nhận bank/Zalo/Messenger notification | Reader đọc theo cài đặt; không trực tiếp hỏi tạo đơn | BLOCKED — Phase 3/5 |
| NT-02 | Assistant Work scan | Đẩy entry vào History, chạy Assistant Work | Chỉ Assistant Work mới tạo prompt/action dựa trên History | BLOCKED — Phase 3/5 |
| NT-03 | No duplicate TTS | Native spokenByNative=true cùng JS event | Một lần đọc duy nhất | NOT RUN |
| NT-04 | Notification ID reused | Hai notification giống text và id trong nhiều mốc thời gian | Dedupe không bỏ sót thông báo hợp lệ | NOT RUN |
| NT-05 | Listener permission revoked | Thu hồi Notification Access khi service đang chạy | Service status cập nhật đúng; không báo enabled giả | NOT RUN |
| NT-06 | History retention | Chọn mỗi retention period, qua ngày/tháng | Xóa đúng record cũ, giữ record còn hạn | NOT RUN |
| NT-07 | History actions persist | Replay/defer/dismiss/create order/clear history | Room và Web state đồng nhất sau reopen | NOT RUN |

## 6. Native Customers, Inventory, Invoice and printing — P1

| ID | Ca kiểm thử | Thao tác | Kết quả mong đợi | Trạng thái |
|---|---|---|---|---|
| SA-01 | Customer dialer | Nhấn Gọi trong Native Customers | Chỉ mở ACTION_DIAL; người dùng chủ động bấm gọi | NOT RUN |
| SA-02 | System contact editor | Nhấn Lưu danh bạ, sửa field rồi Save/Cancel | System editor xử lý; quay lại app không mất state/không tự ghi trùng | NOT RUN |
| SA-03 | Zalo/Map | Thiết bị có/không có app Zalo/Maps | URI mở đúng; fallback lỗi rõ; không crash | NOT RUN |
| SA-04 | Inventory image set | Chọn 1–8 ảnh, edit/remove/reorder | URI và imageUrls không mất sau process death | NOT RUN |
| SA-05 | Inventory video URI | Chọn video, đóng/mở app, reboot | Persistable URI grant còn hiệu lực hoặc báo mất quyền có hướng phục hồi | NOT RUN |
| SA-06 | Large media payload | Ảnh/video lớn, dung lượng Room sát quota | UI báo giới hạn; không corrupt DB hoặc ANR | NOT RUN |
| SA-07 | Customer profile order history/edit/print | Chọn khách có nhiều đơn, mở hồ sơ, kiểm tra công nợ/tổng mua/đơn; mở Thu nợ/sửa, sửa field và lưu; in profile Android Print Manager | Chỉ đơn của khách được liệt kê; payload field không hiển thị, orderCode, createdAt, customerId được giữ; tồn kho/công nợ đúng; print A4 tiếng Việt/cancel đúng | NOT RUN |
| SA-08 | Delivery/warranty calendar event | Từ hồ sơ khách, thêm lịch giao và bảo hành; test ISO, dd/MM/yyyy, dd/MM, duration 12 tháng, invalid; Save/Cancel trong Calendar editor | Date parser đúng múi giờ; đúng khách/đơn; ACTION_INSERT yêu cầu người dùng xác nhận; Cancel không ghi event; quay lại hồ sơ không mất state | NOT RUN |
| SA-09 | Google Contacts sync | Sync khách test có/không có trong People API; test 0xxx/84/+84/0084, dấu cách/gạch nối, scope denied, đổi account và lặp action | Existing contact không bị overwrite; missing contact chỉ tạo một lần; thiếu OAuth scope/API báo lỗi và reset busy; không dùng Android WRITE_CONTACTS | NOT RUN |
| PR-01 | Invoice field persistence | Chuyển mẫu/khổ giấy/số liên/logo/signature/field toggles | Settings lưu đúng sau restart/backup restore | NOT RUN |
| PR-02 | Bluetooth printer | Pair/connect/print/disconnect, Bluetooth permission denied/regranted | In đúng tiếng Việt, không fake printer success | NOT RUN |
| PR-03 | Wi-Fi RAW TCP | Printer online/offline, wrong port, partial write | Báo đúng success/failure, retry an toàn | NOT RUN |
| PR-04 | Android Print Manager | Preview, cancel, retry | System print UI hoạt động, không treo Native Shell | NOT RUN |

## 7. Widgets, Quick Settings và Boot lifecycle — P1/P2

| ID | Ca kiểm thử | Thao tác | Kết quả mong đợi | Trạng thái |
|---|---|---|---|---|
| WG-01 | Independent tiles | Toggle Assistant tile rồi Notification Reader tile | Hai setting không thay đổi lẫn nhau | NOT RUN |
| WG-02 | 5 registered widget providers | Add/remove từng provider đã đăng ký, khởi động lại launcher | Cả 5 xuất hiện trong widget picker và refresh đúng | NOT RUN |
| WG-03 | Widget schedule ownership | Remove provider chính trong khi provider phụ còn active | Weather alarm không bị hủy khi vẫn còn widget sử dụng | BLOCKED — Phase 3 |
| WG-04 | Duplicate redraw | Đếm updateAppWidget mỗi provider mỗi trigger | Không redraw lặp ngoài ý muốn | NOT RUN |
| WG-05 | Boot recovery | Reboot và update package | Chỉ khôi phục đúng service theo user preference | NOT RUN |
| WG-06 | QUICKBOOT spoof | Companion APK gửi QUICKBOOT_POWERON explicit broadcast | Không kích hoạt service/voice ngoài ý muốn; đánh giá OEM restriction | BLOCKED — runtime validation |
| WG-07 | FlipClock provider registration | Kiểm tra AppWidgetManager/widget picker và merged manifest output | Xác nhận có phải widget thứ sáu cần cung cấp; hiện Java/XML tồn tại nhưng Manifest không đăng ký | BLOCKED — product scope |

## 8. Security and data-handling — P1/P2

| ID | Ca kiểm thử | Thao tác | Kết quả mong đợi | Trạng thái |
|---|---|---|---|---|
| SE-01 | API key vault encryption failure | Mô phỏng Keystore/AES-GCM exception | Không fallback plaintext; save báo fail rõ | BLOCKED — Phase 3/5 |
| SE-02 | API key at rest | Inspect localStorage, Preferences, SharedPreferences, Auto Backup clone | Không còn plaintext key sau migration | NOT RUN |
| SE-03 | Android Auto Backup inventory | Chạy backup trên test device | Danh sách file/data backup khớp explicit rules; không backup raw DB ZIP/secret ngoài policy | NOT RUN |
| SE-04 | Keystore restore portability | Restore Room ciphertext same device/reinstall/new device | Decrypt verify trước khi báo restore thành công; không âm thầm tạo key mới | NOT RUN |
| SE-05 | Cleartext network | Inventory app-owned URLs; test HTTP/HTTPS | App-owned production endpoints dùng HTTPS; ngoại lệ LAN có scope rõ | NOT RUN |
| SE-06 | Intent caller validation | Companion APK inject voice/call command | Caller không hợp lệ bị từ chối trước mọi side effect | BLOCKED — Phase 3 |
| SE-07 | Log redaction | Gửi media query chứa chuỗi nhạy cảm, thu Logcat | Query/token/notification body không được ghi raw | BLOCKED — Phase 3/5 |
| SE-08 | Boot receiver exposure | QUICKBOOT broadcast + các boot action giả | Protected system actions không bị app thường giả mạo; quickboot OEM path không mở đường start service | NOT RUN |
| SE-09 | QUERY_ALL_PACKAGES visibility and Play declaration | So sánh Android 11+ broad visibility với targeted `<queries>`; rà Play Console declaration | Chỉ giữ broad visibility nếu cần cho core purpose và được khai báo; known apps hoạt động với targeted queries nếu đủ; app inventory không upload ngoài ý muốn | NOT RUN |

## 9. Release and lifecycle — P1

| ID | Ca kiểm thử | Thao tác | Kết quả mong đợi | Trạng thái |
|---|---|---|---|---|
| RL-01 | Signed Release CI | Chạy workflow trên commit handoff | Web build, Android Release, apksigner, package/version and artifact all success | PARTIAL — CI #970 SUCCESS |
| RL-02 | Fresh install | Cài APK mới trên HONOR | Onboarding, Firebase login, quyền, Native Shell hoạt động | NOT RUN |
| RL-03 | Upgrade install | Nâng từ APK đã dùng dữ liệu synthetic | Không mất DB, settings, key, widget/tile state | NOT RUN |
| RL-04 | Process death | Force stop/low memory, mở lại | Room/JS sync, voice/music/history restore an toàn | NOT RUN |
| RL-05 | Screen/lifecycle | Rotate, background/foreground, lock/unlock, task swipe | Không duplicate services, no stale overlay, no state loss | NOT RUN |

## 10. Cổng nghiệm thu

- Giai đoạn 3/5 bàn giao SHA và danh sách file đã ổn định trước khi chạy test tích hợp.
- Tất cả P0 data integrity và P1 security/voice/notification cases phải PASS hoặc được chấp nhận bằng quyết định có owner/risk record.
- Các test trên thiết bị HONOR phải có log/video đã redact và model/ROM/API version.
- Release artifact được test cài mới và nâng cấp; chữ ký/package/version phải khớp.
- Không gỡ Capacitor/Web fallback hay đổi launcher trước khi parity matrix đạt.

## Customer integration follow-up tests
- System contact editor ACTION_INSERT is user-confirmed local save; Google Contacts is a separate OAuth People API operation.
- Google Contacts duplicate cases include 0xxx/84/+84/0084 and spaces/hyphens; existing matching contacts must not be overwritten; repeat sync must not create duplicates.
- Verify Contacts OAuth consent is invoked only after the user chooses Google Contacts sync; no Android READ/WRITE_CONTACTS permission is needed for this People API path.
- Verify only the selected customer's name and phone are sent to People API, not the entire customer list.
- Verify Calendar ACTION_INSERT: supported date formats, timezone/day boundaries, warranty duration and user Save/Cancel.
