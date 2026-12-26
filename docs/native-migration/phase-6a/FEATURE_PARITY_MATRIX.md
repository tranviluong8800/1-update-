# Giai đoạn 6A — Ma trận đối chiếu tính năng Web và Native

- Repo: `tranviluong8800/1-update-`
- Nhánh: `fix/video-player`
- Ngày rà soát: 2026-12-25 (UTC+7)
- Mục tiêu: ghi nhận đường đi thực tế theo từng tab; không đánh dấu Native chỉ vì có service/plugin.

## Kết luận kiến trúc

`MainActivity` vẫn là launcher và kế thừa `BridgeActivity`. `NativeShellOverlayHost` gắn ComposeView lên content của MainActivity, giữ một Capacitor bridge và WebView hiện hữu. Đây là kiến trúc Native UI chạy song song với Capacitor, chưa phải APK thuần Native độc lập.

## Ma trận đối chiếu

| Tab/nhóm | Phần Native đã xác minh | Phần chưa Native hoặc chưa đủ bằng chứng | Trạng thái |
|---|---|---|---|
| Tổng quan | `OverviewScreen` đọc Room theo UID; doanh thu hôm nay dùng cùng UTC date-key với React; total revenue, khách, kho, công nợ; quick nav Tạo đơn/Khách/Kho/Trợ lý/Thông báo/Lịch sử; refresh/retry; 5 đơn gần nhất Sửa/Zalo/In phiếu, truyền ID đơn vào Native Invoice; weather snapshot + refresh gọi existing `runAutoStormCheck`; nhật ký `vl_notification_logs` + test 10x tái sử dụng existing notification TTS. Regression `nativeOverviewNavigationParity` có 30 assertion | Dashboard Native có Sửa/Zalo/In phiếu/Xóa trực tiếp với xác nhận và Room reconciliation; combinedClickable long-press mở DropdownMenu theo đơn với Sửa/In/Zalo/Xóa. Weather refresh và TTS test vẫn qua WebView event bridge; chưa test runtime trên HONOR | PARTIAL — source parity + Guard #168/Release #1344 SUCCESS at HEAD 68151f2; HONOR runtime pending |
| Đơn hàng | `NativeCreateOrderScreen` tạo/sửa/xóa; tìm kiếm không dấu; chi tiết đơn, 49 ngân hàng/ví, tài khoản nhận đã lưu; Room transaction trừ/hoàn tồn và giữ payload JSON | Cần test dữ liệu thật trên HONOR: field tùy chọn/legacy, nhiều phương thức thanh toán, ảnh/video, lịch giao và công nợ sau restore | PARTIAL — source parity + CI guards PASS; HONOR runtime pending |
| Khách hàng | `NativeCustomersScreen` thêm/sửa/xóa, tìm, bán thêm; Gọi (ACTION_DIAL), Zalo, hồ sơ chi tiết, lịch sử đơn theo customerId/phone/aliases, tổng mua/công nợ, thu nợ/sửa đơn từ hồ sơ, in A4 qua Android Print Manager; lịch giao/bảo hành mở Calendar INSERT; Google Contacts People API và Google Calendar direct sync dùng OAuth token/service hiện có, có xác nhận riêng trước khi PATCH sự kiện cũ; bản đồ giao máy hiển thị ngay trong Compose dialog bằng Leaflet/OpenStreetMap, Nominatim geocoding và OSRM car/bike/foot routing | Map vẫn dùng WebView/JavaScript và dịch vụ OSM công cộng (chưa phải Compose thuần/offline); cần test routing, cache/restore và quyền mạng trên HONOR. Cần test OAuth hết hạn/thiếu scope, trùng contact, đồng bộ/confirm Calendar, print provider, resume sau system activity. ACTION_INSERT không tự ghi ContactsProvider/Calendar Provider; Google Calendar direct sync đi qua HTTPS API đã allowlist | PARTIAL — map in-app OSM/OSRM source present; CI Guard/Release and HONOR runtime pending |
| Kho hàng | `NativeInventoryScreen` thêm/sửa/xóa; tìm kiếm/template; tối đa 8 ảnh, video URI bền, năm SX/bảo hành/tình trạng, tồn phân số, tạo đơn gắn inventoryId; giữ JSON field ẩn | Cần test media sau restore/nâng cấp, hiệu năng kho nhiều ảnh và thao tác thật trên HONOR | PARTIAL — source parity + CI guards PASS; HONOR runtime pending |
| Trợ lý AI | `NativeAssistantScreen` Compose gửi lệnh qua bridge hiện có, đọc hội thoại, dùng `AudioCoordinator` và cùng mic ownership với wake service; MainActivity xác thực HMAC cho intent nội bộ và loại command text từ caller ngoài; AI call-contact chỉ mở dialer sau thao tác Gọi ngay; Assistant Work quét History riêng, hỏi Tạo đơn máy/Không và nghe tối đa 10 giây, chỉ một phiên mic | Cần kiểm tra TTS, voice wake/command, nền/lock-screen, process death, companion APK giả mạo intent và toàn bộ hành vi trên HONOR; không có mic engine thứ hai | NATIVE UI — Guard #299 source tests PASS; runtime pending |
| Web | `NativeWebScreen` dùng Compose và `EmbeddedBrowserManager`, quản lý tab/URL/history/bookmark | Nội dung website vẫn chạy trong browser/WebView; không dùng nó làm bằng chứng cho các tab nghiệp vụ khác đã Native | NATIVE SHELL + WEB CONTENT |
| Đọc thông báo | `NativeNotificationScreen` quản lý Notification Listener, công tắc reader độc lập, chế độ đọc/DND, app theo dõi, lọc thông báo chưa đọc và đánh dấu đọc; Reader chỉ lưu History/TTS, không tạo inquiry prompt hoặc chạy Assistant Work; Assistant Work có effect riêng quét History mới và đánh dấu scanned | Cần test thông báo ngân hàng/Zalo/Messenger, thu hồi/cấp quyền, TTS/replay, mic 10 giây và resume trên HONOR | PARTIAL — 57 settings assertions + 12 boundary + 31 Assistant Work History assertions; HONOR runtime pending |
| Lịch sử | `NativeHistoryScreen` đọc Room snapshot, xem nguồn/nội dung gốc, lọc nhóm, xóa log/gợi ý, defer/dismiss/remind và tạo đơn từ nhóm chuyển khoản/đặt cọc; trạng thái đồng bộ React | Cần kiểm thử retention, đồng bộ sau Web fallback/resume và dữ liệu notification thật trên HONOR | PARTIAL — 59 parity assertions + CI Guard #118 PASS; HONOR runtime pending |
| Cài đặt | `NativeSettingsScreen` Compose có thông tin cửa hàng, API key slots, Firebase diagnostics, voice, permissions, invoice template/Wi-Fi printer, JSON backup/restore, Google Drive list/restore/delete, sao lưu tự động, TTS engine/voice Android, âm lượng Media, logo/chữ ký hóa đơn và tự đồng bộ khách vào Danh bạ có xin quyền/chống trùng; API/service keys dùng vault Keystore riêng, thao tác lưu/xóa/định tuyến chờ xác minh ghi an toàn | Cần đối chiếu toàn bộ field/validation với `TabSettings`, test credential migration/backup restore partial, máy in và quyền nền trên thiết bị | PARTIAL — source guards PASS; HONOR permissions/restore/printer runtime pending |
| Hóa đơn/in | `NativeInvoiceScreen` Compose chọn đơn từ Room, nhận `initialOrderId` từ Dashboard để tự chọn hóa đơn; template/khổ giấy/trường in, bật/tắt ảnh máy/logo ngân hàng có lưu; Android Print Manager HTML hỗ trợ logo/ảnh/chữ ký và 1–2 bản; Wi-Fi RAW TCP truyền số bản đã chọn; Native có nhập tên/IP/cổng, chọn máy đã lưu, lưu mặc định, kiểm tra TCP và in thử ESC/POS; thermal ESC/POS text-only. Regression `nativeInvoicePrintParity` có 25 assertion; Native list 20 template IDs khớp danh sách Web; Android Print Manager dùng metadata/accent/template CSS, carbon template ép 2 bản; Dashboard regression 39 assertion | HTML vẫn chưa tái tạo 1:1 toàn bộ layout đặc biệt của React (QR/label/thermal cần đối chiếu); ảnh HTTPS cần runtime kiểm chứng; cần test PDF/JPG, tiếng Việt và in thực trên printer/provider/HONOR | PARTIAL — source/Guard #168/Release #1344 SUCCESS at HEAD 68151f2; printer/provider runtime pending |
| Google Drive/khôi phục | Native Settings có UI backup/restore; `NativeGoogleDrivePlugin` dùng token AES-GCM trong vault riêng, gắn Firebase UID, xác minh read-back và HTTPS host/path allowlist; Room snapshot mới nhất được dùng khi Native Shell hoạt động | Cần test OAuth hết hạn/thiếu scope, backup/restore partial và xuyên thiết bị, giữ UID/field, không restore credential; đối chiếu `DATA_COVERAGE_AUDIT.md` | PARTIAL — source guards PASS; device round-trip pending |
| Quick Settings/widgets | Manifest có tile/service và 5 widget provider; CI có bước kiểm tra 5 widgets | Cần test thao tác thực trên HONOR: add/remove/update/click/reboot; khai báo/CI không thay test thiết bị | DEVICE TEST REQUIRED |
| API keys | Android AI/service key vault AES-GCM dùng Keystore alias tách biệt; staging/commit/decrypt/read-back trước publish; encrypted vault là nguồn sự thật; migration chỉ xóa localStorage/Capacitor Preferences sau xác minh; widget weather key và Google Drive token có vault riêng; backup rules loại trừ credential prefs và pre-Room raw DB archives | Runtime migration/backup forensic chưa test; WebView LevelDB/CapacitorStorage chưa thể loại trừ riêng từng key; Room/API ciphertext không portable qua cài lại/thiết bị khác nếu thiếu recovery flow; PII query/summary Room vẫn plaintext | OPEN SECURITY / DATA AVAILABILITY — source guards PASS; device restore and recovery pending |

## Test tối thiểu trước nghiệm thu

### Sales — chỉ dùng DB bản sao
- Tạo đơn với khách mới/đã có/không gắn khách; các phương thức cọc và thanh toán còn lại.
- Sửa từng field, đổi khách/số điện thoại, đổi mặt hàng/số lượng, phí ship/người trả ship, COD, ngày giao.
- Xóa đơn: kiểm tra hoàn tồn kho, công nợ, thống kê khách.
- Thêm/sửa/xóa khách; đổi điện thoại; bán thêm từ khách.
- Thêm/sửa/xóa hàng kho; ảnh/video/giá/tồn kho/bảo hành/năm sản xuất/tình trạng.
- So sánh JSON payload đầy đủ trước/sau với React, không chỉ so sánh các cột summary.

### AI/notification/history
- Độc quyền microphone; chuyển WAKE → COMMAND; TTS trong khi nhạc phát; không chạy hai mic engine.
- Notification Reader chỉ đọc; Assistant Work mới xử lý gợi ý tạo đơn.
- Cấp/thu hồi Notification Listener; test thông báo ngân hàng/Zalo/Messenger, replay, mark-read, retention và clear history.
- Mở màn hình quản lý Web từ Native rồi Back: trở lại đúng tab, đúng state, không khởi tạo trùng service.

### Settings/Drive/invoice/browser/device
- Settings: API key, voice, backup schedule, permission wizard, printer, invoice template, shop location, maps, calendar.
- Drive: test Native transport và WebView fallback; field optional/null; không upload secret.
- Invoice/print: preview, PDF/JPG, Bluetooth/Wi-Fi, template, logo/chữ ký và tiếng Việt.
- Browser: tab restore, bookmark, custom source, file chooser, download, fullscreen và media lifecycle.
- HONOR: test tile/widget thực, assistant/notification tile phải độc lập.

## Điều kiện PASS

1. Mỗi thao tác React có Native tương ứng, hoặc xác định rõ đó là nội dung website/browser được giữ có chủ đích.
2. Dữ liệu đầu vào/đầu ra đầy đủ, không mất field, không đổi owner UID.
3. Back/resume/rotate/process death/reopen không làm mất trạng thái.
4. Có test result, commit SHA, thiết bị và Android API level.
5. Không gỡ đường lui, không xóa Web UI cũ trước khi nghiệm thu.

**Không dùng build xanh hoặc tên class Native để thay bằng chứng feature parity.** Tại HEAD `2e28e391ce9934be6bf5d177cd523cfad9b6a327`, repository có regression source tests trong `tests/*.test.*` và Native JVM data-integrity guard; CI Guard #118 và Release #1294 đều SUCCESS. Release vẫn build Web bundle và sync Capacitor: đây là Native UI song song trong APK hybrid, chưa phải APK Native-only. Chưa có bằng chứng kiểm thử thao tác thực trên HONOR/MagicOS; do đó Giai đoạn 3 chưa đủ điều kiện nghiệm thu.


## 6. Bảo mật transport và Android Auto Backup

Static review tại HEAD `06f95a9` phát hiện:
- Global cleartext HTTP được cho phép bằng `usesCleartextTraffic=true` và `base-config cleartextTrafficPermitted=true`.
- `allowBackup=true`, thiếu `fullBackupContent`/`dataExtractionRules`; system Auto Backup có thể lấy SharedPreferences, Room DB và external app files.
- Native DB ZIP lưu trong external app files; Room có summary PII plaintext dù full JSON payload mã hóa.
- Room ciphertext dựa Android Keystore; backup file không tự bảo đảm key có thể portable sang máy mới.
Xem bằng chứng, mức độ và test bắt buộc trong `SECURITY_BOUNDARY_AUDIT_2026-12-25.md`.


## 7. Exported Intent security

`MainActivity` được export để nhận ACTION_ASSIST/ACTION_VOICE_COMMAND; code hiện lấy extra `vl_pending_voice_command` rồi đẩy vào AI assistant handler mà chưa thấy xác minh caller/default-assistant identity. Xem SEC-INTENT-01 trong `SECURITY_BOUNDARY_AUDIT_2026-12-25.md`; cần test companion APK, không thử trên tài khoản/dữ liệu thực.


## 8. Permission scope

- `contactsSms` alias gộp READ_CONTACTS/CALL_PHONE/SEND_SMS; cần tách just-in-time.
- CALL_PHONE được dùng với ACTION_CALL trực tiếp khi permission có sẵn; kết hợp SEC-INTENT-01 tạo rủi ro gọi điện qua lệnh ngoài không xác thực.
- Native `sendSms()` có direct SmsManager call nhưng chưa tìm thấy frontend call site trong các file TS đã kiểm tra; không kết luận đang được sử dụng.
- Các VoiceInteraction, Recognition, NotificationListener và Quick Settings services exported có bind permission; MainActivity là ngoại lệ cần xác thực nguồn lệnh.
Xem `PERMISSION_SCOPE_AUDIT_2026-12-25.md`.


## 9. Native customer contact actions — HEAD 89e973d

Commit 89e973dbd2e57de84f4b5f3661203c3a3693ce1e bổ sung:
- Gọi: mở system dialer bằng ACTION_DIAL; người dùng tự bấm Gọi.
- Zalo: mở URL zalo.me theo số điện thoại.
- Bản đồ: mở geo search theo địa chỉ.
- Lưu danh bạ: mở system contact editor bằng ACTION_INSERT; người dùng hoàn tất lưu trong UI hệ thống.
- Xóa khách tách thành nút riêng.

Đây là đường thao tác an toàn hơn direct call/direct contacts write từ màn hình khách hàng. Nó không đóng SEC-INTENT-01 vì external assistant intent vẫn có đường khác vào TabAssistant/bridge. Cần test quay lại app sau khi đóng system contact editor, số điện thoại thiếu/sai và không có app xử lý Zalo/Maps.


## 10. Widget provider registration check

Manifest hiện đăng ký năm widget provider: WeatherCalendar, SplitGlass, HeroCenter, UltraClear và Horizon. FlipClockWeatherWidgetProvider.java cùng XML metadata tồn tại nhưng không có receiver entry trong Manifest nên không phải widget độc lập có thể bind từ launcher tại HEAD 4d47150. Nếu sản phẩm muốn có FlipClock làm widget thứ sáu, cần quyết định và thêm đăng ký sau khi chủ sở hữu Giai đoạn 3/5 bàn giao; nếu không, đánh dấu class/resource này là legacy/orphan. Android yêu cầu provider subclass được đăng ký trong Manifest với APPWIDGET_UPDATE filter và provider metadata.
