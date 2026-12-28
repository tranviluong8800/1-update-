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

- Đơn hàng Native đã bổ sung tìm kiếm không phân biệt dấu theo mã đơn/khách/SĐT/tên máy, màn chi tiết đầy đủ thông tin khách–máy–tiền–vận chuyển–thanh toán–tài khoản nhận–giao hàng–bảo hành–ghi chú và mở lại đúng bản ghi để sửa. Có danh mục 49 ngân hàng/ví, tìm theo tên/mã/BIN, lưu và dùng lại tài khoản nhận chuyển khoản. Native repository đã có trừ tồn khi tạo/sửa, hoàn tồn khi sửa/xóa, xử lý đơn legacy thiếu inventoryId bằng tên máy duy nhất và giữ số lượng lẻ. Test nguồn: 58 assertion parity đơn/ngân hàng + 24 assertion vòng đời tồn kho; vẫn cần thao tác thực tế trên HONOR.
- Kho Native đã có tìm kiếm không dấu theo tên/tình trạng/năm/bảo hành, mẫu gợi ý từ Kho và Đơn hàng, ảnh xem trước/chi tiết tối đa 8 ảnh, video với quyền URI đọc bền, năm sản xuất/bảo hành/tình trạng, chỉnh tồn ±1 giữ số lẻ và tạo đơn nhanh gắn đúng inventoryId. Form sửa khởi tạo từ JSON gốc để giữ trường chưa hiển thị. Giải mã ảnh đã chuyển sang Dispatchers.IO. Test nguồn Native Inventory hiện 49 assertion; cần kiểm tra file media sau restore/nâng cấp và thao tác thật trên HONOR.
- Đường Room ↔ React ↔ localStorage đã được kiểm tra ở mức source contract: Native CRUD publish snapshot mã hóa và tombstone, đóng Native Shell kích hoạt đọc Room/hợp nhất, rồi cập nhật localStorage. Google Drive smart backup đọc snapshot Room mới nhất khi Native Shell đang hoạt động, không ghi đè ngược Room bằng dữ liệu cũ. Test hợp đồng đồng bộ: 42 assertion; vẫn cần kiểm thử round-trip thực tế trên thiết bị.
- Native JSON export thay dữ liệu đơn/khách/kho cũ bằng bản ghi Room; import/restore đọc Room trước, hợp nhất partial snapshot, ghi Room thành công rồi mới cập nhật localStorage/React. JSON Native đã lọc đệ quy API key/token/client secret/password, giữ trường cài đặt không nhạy cảm. Test: 20 assertion scrub JSON và 42 assertion đồng bộ/restore; chưa thực hiện restore xuyên thiết bị.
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
- Google Contacts dùng People API hiện có; Google Calendar direct sync dùng `upsertOrderCalendarReminders`/`syncRemindersBatch` với OAuth token hiện tại, không tự đổi tài khoản. Sự kiện cũ cần cập nhật sẽ yêu cầu xác nhận trước PATCH; Calendar `ACTION_INSERT` vẫn là lựa chọn thêm thủ công. Bản đồ giao máy hiện có Leaflet/OpenStreetMap + Nominatim + OSRM cho ô tô/xe đạp/đi bộ trong Compose dialog, nhưng phần bản đồ vẫn là WebView/JavaScript, phụ thuộc mạng/dịch vụ công cộng và chưa có offline map. Cache địa chỉ geocode đã chuyển sang RAM, không ghi địa chỉ khách vào WebView localStorage.

## Cập nhật Bán hàng/Kho/Room — 25-12-2026

- Native Order: tìm kiếm, chi tiết đơn, phương thức thanh toán và bank picker 49 mục; tài khoản ngân hàng lưu được và dùng lại. `NativeOrderSavedBankParity` có 58 assertion.
- Native Inventory: search/template, ảnh xem trước và chi tiết, video URI có quyền đọc bền, điều chỉnh tồn phân số, tạo đơn nhanh từ đúng máy và giữ nguyên JSON ẩn khi sửa. `NativeInventoryScreenParity` có 49 assertion.
- Stock lifecycle Native: tạo/sửa/xóa đơn hoàn/trừ đúng số tồn, hỗ trợ đơn cũ thiếu inventoryId khi tên máy duy nhất; `NativeOrderStockRepositoryContract` có 24 assertion.
- Room ↔ React ↔ localStorage ↔ Google Drive/JSON export/restore: `NativeRoomReturnSyncParity` có 42 assertion; Native JSON credential scrub có 20 assertion.
- Guard #79 SUCCESS tại commit `a15bfbdcf78a2d5356b1c5c692885b653f1272d8`. Release #1248 SUCCESS tại commit `6c35e2c0a7e460f64803ee96206ef8c61d52c10f`; Release #1255 đang chạy trên commit Guard #79. Không dùng kết quả Release cũ để khẳng định APK mới nhất đã xác minh.
- Các cổng runtime còn mở: Android install/upgrade và restore dữ liệu; video/media sau process death; in thực tế; quyền nền và đồng bộ; hiệu năng khi mở kho nhiều ảnh; kiểm thử trên HONOR/MagicOS. Giai đoạn 3 vẫn **IN PROGRESS**, launcher không đổi.

## Cập nhật Native History và Notification — 25-12-2026

- Native History: xem nguồn app, nhóm, người gửi, thời gian, thông tin trích xuất; mở nội dung gốc và câu hỏi trợ lý riêng biệt; chỉ gợi ý chuyển thẳng sang tạo đơn với nhóm chuyển khoản/đặt cọc; hẹn lại/bỏ qua theo trạng thái hiện tại. Regression `tests/nativeHistoryParity.test.ts` hiện có 59 assertion.
- Nút tạo đơn từ Native History mở thẳng Compose Sales/Create, điền khách, số điện thoại, sản phẩm, tiền cọc, phương thức chuyển khoản, ngân hàng/BIN/logo đã nhận diện, ngày giao và ghi chú. Form tạo mới reset trạng thái ship payer/bảo hành/ngân hàng cũ; không tạo một React order-prefill ẩn phía sau Native form.
- Trạng thái `ordered/deferred/dismissed/reminded` cập nhật tức thời trên Native và đồng bộ về state React dùng chung; lý do hẹn lại được giữ. Hành động Native dùng `history:markSuggestionOrdered` riêng để tránh chạy handler mở form Web.
- Native Notification Reader: chế độ đọc Tất cả/App đã chọn/Quan trọng/Tắt đọc, ngoại lệ DND, công tắc reader riêng biệt với Trợ lý giọng nói; danh sách app được chọn chỉnh ngay Native và ghi lại vào `vl_monitored_apps` dùng chung; danh sách thông báo lọc theo app đã chọn và trạng thái chưa đọc từ `vl_notifications`; đánh dấu từng thông báo/tất cả app đã chọn đồng bộ về React. Regression `tests/nativeNotificationSettingsParity.test.ts` hiện có 57 assertion.
- Các thay đổi trên chỉ nối vào `NotificationReaderService`/App handler hiện có; không tạo mic engine thứ hai, không gộp Notification Reader với Assistant Work.
- Guard #118 SUCCESS trên commit `2e28e391ce9934be6bf5d177cd523cfad9b6a327`; Native History có 59 assertion, Native Notification Settings có 57 assertion và toàn bộ Native data-integrity JVM tests thành công. Release #1294 trên cùng commit SUCCESS: build Release, xác minh chữ ký V2, package `com.viluong.ai.business`, version và upload artifact đều hoàn tất. Sau đó HEAD tiếp tục được cập nhật bằng commit tài liệu parity `7f459c1da3c04f391d755a653507f01edaea8ee8`; Guard #119 và Release #1295 đang chạy cho HEAD này, chưa được tính PASS cho tới khi kết thúc. Chưa kiểm thử hành vi thông báo thực trên HONOR/MagicOS.


## Tiếp tục Giai đoạn 3 — cập nhật mã nguồn và xác minh CI ngày 25-12-2026

- Native Overview được nối callback điều hướng nội bộ: mở nhanh Tạo đơn, Khách hàng, Kho hàng, Trợ lý AI, Đọc thông báo và Lịch sử; bấm đơn gần đây mở đúng payload đơn trong Native form để sửa; có tải lại và trạng thái lỗi có retry. KPI công nợ chuyển tới Khách hàng; số đơn chỉ là chỉ số, không giả điều hướng.
- Doanh thu hôm nay lọc theo cùng khóa ngày UTC từ `createdAt.slice(0,10)` như React `TabOverview`; vẫn hiển thị tổng giá trị toàn bộ đơn ở dòng phụ. Test `tests/nativeOverviewNavigationParity.test.ts` có 19 kiểm tra source contract.
- Hóa đơn Native khôi phục các tùy chọn ảnh máy và logo ngân hàng (mặc định bật như Web), lưu lựa chọn; Android Print Manager tạo HTML có logo cửa hàng, ảnh máy, logo ngân hàng, chữ ký theo lựa chọn; URL ảnh chỉ chấp nhận HTTPS hoặc data-image. In Wi-Fi truyền đúng số liên đã chọn; thermal ESC/POS Bluetooth/Wi-Fi vẫn là bản in ký tự, không tuyên bố hỗ trợ ảnh. Test `tests/nativeInvoicePrintParity.test.ts` có 15 kiểm tra.
- Native Keystore restore được gia cố: giải mã Room/API vault chỉ lấy alias đã tồn tại, không tự tạo khóa mới khi đọc; API vault từ chối lưu nếu AES-GCM thất bại, giữ nguyên ciphertext cũ và báo lỗi thay vì ghi bản rõ. Test `tests/nativePayloadCipherRestoreGuard.test.ts` có 10 kiểm tra. Android runtime path của `apiKeyManager.ts`/`serviceKeys.ts` đã chuyển sang hai vault Keystore tách biệt; bản localStorage/Capacitor Preferences cũ chỉ là nguồn migration và được xóa sau khi encrypted read-back xác minh. Vẫn cần test migration thực tế, lỗi Keystore, gỡ/cài lại và portability khi chuyển thiết bị.
- Guard #121 SUCCESS tại `6bbee6c6aa3f368837c0a455a2e7283afc6fc711`; Guard #123 SUCCESS tại `d82872871278dc7e94230ac51f31d67c13a501bd`; Guard #124 SUCCESS tại `e9e1a3116fae4e2731a7ea6d0464020178693fab`; Guard #125 SUCCESS tại `edaa434caba88564fdabaa293d02dd1916d4ef87`; Guard #126 SUCCESS tại HEAD trước cập nhật tài liệu `ee471ab8d8c0591a4929c921b649c05825ad7b3a`. Guard #122 FAILURE do assertion source-test quá chặt với biểu thức ảnh; đã sửa test ở commit `d828728`, Guard #123 chạy lại PASS.
- Release #1297 SUCCESS trên `6bbee6c6...` với artifact ký; #1298 SUCCESS trên `4d39e3e...`; #1299 SUCCESS trên `d828728...`. Release #1300/#1301/#1302 khi cập nhật ghi nhận vẫn đang chạy, không dùng làm bằng chứng hoàn tất. Các build trước chứng minh CI pipeline có thể build APK ký, không thay cho build ở HEAD mới nhất.
- Không chạy được thiết bị HONOR/ADB từ môi trường hiện tại. Runtime install/upgrade, restore, quyền, widgets, media sau process death và printer vật lý vẫn là các cổng nghiệm thu bắt buộc. **Giai đoạn 3 chưa hoàn tất.**


## Cập nhật Dashboard Native — 25-12-2026

- Dashboard Compose hiện đọc snapshot thời tiết `vl_weather_snapshot`, có nút cập nhật dispatch vào `handleRefreshWeather/runAutoStormCheck` và chờ snapshot mới; không triển khai weather client hoặc GPS engine thứ hai.
- Dashboard đọc tối đa 6 dòng từ `vl_notification_logs`; nút Test 10x dispatch sang `handleReplayLastNotificationTenTimes` để tái sử dụng AudioCoordinator/Notification TTS hiện có. Notification Reader và Assistant voice vẫn là hai luồng công tắc riêng.
- Đơn gần đây có thao tác Sửa, Zalo và In phiếu. Zalo tái sử dụng `nativeOpenZalo`; In phiếu mở `NativeInvoiceScreen` và truyền đúng ID đơn đang chọn để tự chọn trước trong danh sách hóa đơn.
- Regression `tests/nativeOverviewNavigationParity.test.ts` hiện có 30 source assertions; Guard #129 SUCCESS tại commit `300db95d912eaa131ade713eabb0b8118515c33f`. Commit mới `cceca19fa1371e5cdf57b4dcc53fc01d42c64e76` có thêm Zalo/preselect invoice, Guard #130 và Release #1306 đang chờ kết quả.
- Release #1302 SUCCESS trên `ee471ab8...`, #1303 SUCCESS trên `e2134ca...`, #1304 SUCCESS trên `1bee694...` (artifact release APK 78,147,083 bytes). Release #1305 đang chạy trên `300db95...`; #1306 chạy trên commit mới, chưa tính PASS.
- Dashboard Native có thao tác Sửa/Zalo/In phiếu/Xóa trực tiếp cho từng đơn gần đây; Xóa có xác nhận, trạng thái đang xử lý và gọi Native repository để hoàn tồn/cập nhật dữ liệu. Native đã có combinedClickable long-press mở DropdownMenu theo đúng đơn với Sửa/In phiếu/Zalo/Xóa; các nút thao tác tường minh vẫn giữ. Tác vụ Test 10x đã chuyển sang gọi trực tiếp `NotificationReaderService` và `AudioCoordinator` dùng chung, không còn cần WebView event; nút cập nhật thời tiết vẫn giữ event tới forecast pipeline hiện có trong App để tránh tạo weather client thứ hai.
- **Giai đoạn 3 chưa hoàn tất:** runtime HONOR/MagicOS, thiết bị/printer, widget/tile, restore/cài nâng cấp, media process-death và kiểm thử quyền nền vẫn cần thiết bị thật.


## Tiếp tục Giai đoạn 3 — Native Settings, Contacts và máy in — 25-12-2026

- Native Settings có Google Drive list/restore/delete, xác nhận trước thao tác phá hủy; công tắc sao lưu tự động 23:00 dùng scheduler chung hiện có.
- Native Settings bổ sung các công tắc tự động hóa, chọn engine/voice TTS đã cài trên Android, điều chỉnh âm lượng Media qua audioTaskManager, chọn logo/chữ ký cửa hàng và nén ảnh ở luồng nền trước khi lưu.
- Tự đồng bộ khách vào Danh bạ đã được đưa khỏi vòng đời riêng của GoogleDriveSyncPanel trên Android về App runtime dùng chung; Native toggle xin READ/WRITE_CONTACTS trước khi bật, chỉ chạy sau Room hydration, khóa chống lặp theo customer/name/phone và dừng batch khi dữ liệu thay đổi. Web panel không chạy vòng đồng bộ thứ hai trên Android.
- Native Invoice có ô nhập tên/IP/cổng máy in Wi-Fi; cổng cho phép xóa và nhập lại, kiểm tra TCP và in thử ESC/POS. Bản in thử dùng ký tự xuống dòng thật; lỗi escape đã được regression test khóa lại.
- Regression mới: nativeOverviewNavigationParity 39 assertion; nativeSettingsContactsParity 13 assertion; nativeInvoiceWifiPrinterParity 15 assertion; nativeInvoicePrintParity 25 assertion (20 template IDs khớp chính xác danh sách Web, Android Print Manager dùng template metadata/CSS, carbon two-copy ép 2 bản trên cả 3 transport). Các bộ Drive, Automation, Media Volume, Invoice Assets và Native TTS cũng nằm trong Guard.
- Guard #168 SUCCESS trên HEAD 68151f2c450bff94db8c9f5a8229876fca3da1e0. Release #1344 SUCCESS trên đúng HEAD 68151f2c450bff94db8c9f5a8229876fca3da1e0: TypeScript, bundle, Capacitor sync, 5 widget checks, Gradle Release, xác minh chữ ký V2/package/version và upload artifact đều SUCCESS; artifact 78,195,969 bytes. Release #1342 SUCCESS trên commit 6b402349ab4ef0c26d91ae3c7da71c5eba7611de.
- main vẫn giữ SHA c9d42e2216c77ae5a2c6389e4bc275c280d33fb8. Không có kiểm thử HONOR/ADB thực tế trong môi trường hiện tại; install/upgrade, permission, restore, widget/tile, media process-death và máy in vật lý vẫn là cổng nghiệm thu thiết bị.
- Giai đoạn 3 chưa được đánh dấu hoàn tất: còn cổng runtime HONOR/MagicOS (install/upgrade, permission, restore, widget/tile, media process-death, mic/TTS nền, 20 mẫu hóa đơn, máy in vật lý), cleartext HTTP policy cho browser/LAN, Keystore portability và OAuth/account-switch, backup/Logcat forensic. Room typed PII, Room payloadJson migration, package visibility, direct call/SMS và Android backup đã được source-mitigate + regression; chưa thay thế runtime acceptance.



## Tiếp tục Giai đoạn 3 — bảo mật credential, backup và voice intent — 26-12-2026

- Android AI API Key và service API Key dùng hai vault AES-GCM tách biệt bằng Android Keystore. Native write staging → commit → decrypt/read-back → so khớp payload → mới publish; vault mã hóa hợp lệ là nguồn dữ liệu có thẩm quyền, không cho bản plaintext cũ hồi sinh key đã xóa.
- Migration Android đọc bản localStorage/Capacitor Preferences cũ như nguồn phục hồi một lần; chỉ xóa bản cũ sau khi lưu mã hóa và đọc kiểm tra chính xác. Khi bridge/Keystore lỗi, giữ bản phục hồi cũ, cảnh báo và không tạo bản plaintext mới.
- Google Drive OAuth token được mã hóa trong SharedPreferences riêng, gắn Firebase UID, xác minh sau ghi và chỉ giải mã bằng Keystore alias đã tồn tại. Nếu ghi thất bại, token chỉ giữ trong RAM phiên hiện tại; không tạo bản localStorage mới.
- Widget weather key đã tách khỏi file SharedPreferences chứa giao diện/cache, có AES-GCM alias riêng, migration ciphertext có xác minh và tombstone để không hồi sinh key sau khi người dùng xóa.
- Android Backup vẫn bật. Rule legacy và Android 12+ loại trừ credential SharedPreferences, private notification cache, archive trước Room và đúng bốn file Room DB/WAL/SHM/journal do ciphertext phụ thuộc Android Keystore theo thiết bị. Không loại trừ toàn bộ database/files/external-files; preferences an toàn và database không liên quan vẫn eligible.
- MainActivity xác minh HMAC-SHA256 cho intent nội bộ của VoiceInteractionService/foreground service/bubble; loại bỏ command extras không tin cậy, kiểm tra Android default-assistant role với system ASSIST. Lệnh gọi điện của AI chỉ tạo thẻ chờ xác nhận; người dùng bấm Gọi ngay mới mở dialer, sau đó xác nhận lần cuối trên dialer.
- Notification Reader native vẫn ghi History nhưng không gọi proactive Assistant Work analyzer. Media query không còn ghi nguyên văn vào Logcat và yêu cầu phát lại chờ mở khóa tự hết hạn sau 24 giờ.
- Regression bổ sung: API vault 76 assertion; widget secret 17; backup exclusion 21; Google Drive token 17; assistant intent HMAC 28; assistant call confirmation 11; Notification Reader boundary 8; media privacy 8.
- Guard #? tại commit `54b45cb2d2391af3c2834e83664d2cfcfa1b670a` SUCCESS: 11 nhóm Bun test, 0 lỗi; các Native JVM data-integrity guards đều SUCCESS. Commit tiếp theo thay câu thông báo xác nhận dialer và cập nhật test/docs đang chờ Guard/Release riêng; không dùng Guard cũ để kết luận HEAD mới đã xanh.
- `main` giữ nguyên SHA `c9d42e2216c77ae5a2c6389e4bc275c280d33fb8`; chỉ làm trên `fix/video-player`.
- Các việc chưa thể đóng bằng CI: backup forensic và restore Google Drive trên thiết bị sạch; chuyển thiết bị/gỡ-cài lại và phục hồi/re-auth Keystore; PII còn lại trong WebView localStorage/LevelDB và archive lịch sử cần forensic; cleartext HTTP policy cho browser/LAN; QUICKBOOT delivery trên HONOR; Google OAuth scope/account-switch; app visibility Android 11+/MagicOS; runtime install/upgrade, quyền, widget/tile, mic/TTS nền, media process-death, 20 mẫu hóa đơn và máy in thật.
- **Giai đoạn 3 tiếp tục IN PROGRESS. Không có xác nhận HONOR/ADB thật; không đánh dấu hoàn tất khi các cổng runtime và security còn mở.**



## Cập nhật tách Notification Reader và Assistant Work qua History — 26-12-2026

- Native Notification Reader chỉ ghi thông báo vào History và thực hiện TTS theo cấu hình Reader. Handler Reader không tự tạo customer-inquiry prompt hoặc chạy Assistant Work cho event Native.
- Mỗi History entry có source, cờ eligible và scanned. Khi có entry Native mới, effect Assistant Work độc lập đọc History, tái dựng NotificationItem và phân tích theo nhóm bank transfer/deposit, customer inquiry, delivery/warranty. History được restore từ backup đánh dấu đã scan để không phát lại prompt cũ.
- Assistant Work hiển thị hành động xác nhận rõ ràng: Tạo đơn máy / Lưu khách & Nhắc / Không / Xem gốc; câu trả lời giọng nói Có/Không/Để sau dùng lại mic owner hiện có. Cửa sổ nghe tối đa 10 giây, mỗi đợt chỉ có một prompt chiếm mic; bấm hành động sẽ hủy phiên nghe và callback TTS cũ không được mở mic lại.
- Regression `nativeAssistantWorkHistoryScan.test.ts`: 31 assertions; `nativeNotificationReaderBoundary.test.ts`: 12 assertions. Guard #299 SUCCESS tại commit `bedb38f76ab633579cc691747d54d7dfcf0b623c`, 11 nhóm Bun test PASS, 0 FAIL và toàn bộ isolated Native JVM data-integrity guards PASS.
- Release #1475 đang chạy trên đúng commit `bedb38f76ab633579cc691747d54d7dfcf0b623c`; chưa xác nhận APK ký/V2 cho đến khi job hoàn tất.
- Không có thiết bị HONOR/ADB trong môi trường hiện tại; kiểm thử TTS thực tế, mic 10 giây, thông báo ngân hàng/Zalo/Messenger, quyền listener và process-death vẫn là cổng runtime.
- **Giai đoạn 3 vẫn IN PROGRESS.**



## Cập nhật giới hạn Broadcast khởi động Android — 26-12-2026

- `BootCompletedReceiver` chuyển sang `android:exported="false"`: ứng dụng bên thứ ba không thể gửi broadcast giả để kích hoạt luồng khởi động; các action hệ thống BOOT_COMPLETED, LOCKED_BOOT_COMPLETED, MY_PACKAGE_REPLACED và QUICKBOOT_POWERON vẫn được khai báo, logic khởi động widget/Notification Listener/Assistant không bị xóa.
- Regression `nativeBootReceiverSecurity.test.ts`: 15 assertion về exported boundary, danh sách action, goAsync/finally và cấu hình bật foreground service khi boot.
- Guard #306 SUCCESS tại commit `5d51d914c56f488a8d87efca9bdf1482f507d9a7`: 11 nhóm Bun test PASS, 0 FAIL; toàn bộ Native JVM data-integrity guards PASS. Release #1482 đang chạy trên đúng HEAD; chờ Gradle Release, V2 signing, package/version và artifact xác nhận.
- QUICKBOOT_POWERON do OEM phát hay không và việc tự khởi động trên HONOR/MagicOS vẫn cần kiểm thử thiết bị; không tuyên bố runtime đã xác minh.
- **Giai đoạn 3 vẫn IN PROGRESS.**



## Chốt vòng kiểm thử Assistant Work — một cửa sổ nghe 10 giây, dừng mic đúng phiên — 26-12-2026

- Assistant Work chỉ mở phiên nghe sau khi TTS prompt kết thúc; một batch History chỉ cho một prompt sở hữu mic. Nếu mic đang nghe lệnh khác, gợi ý được lưu chờ, không chen vào phiên hiện tại.
- Chỉ có một cửa sổ nghe 10 giây, không hỏi lại và không gia hạn. Hết giờ hoặc câu trả lời không rõ thì lưu trạng thái deferred, không tự mở phiên nghe thứ hai.
- Thao tác Tạo đơn máy / Lưu khách & Nhắc / Không / Để sau hủy timer, đánh dấu trạng thái trước; callback TTS đang xếp hàng sẽ bỏ qua nếu gợi ý đã được xử lý.
- App gửi stop signal tới đúng `FloatingAssistantBubble` — mic owner đang dùng — để gọi `endAssistantSession`, không tạo SpeechRecognizer/AudioRecord thứ hai. Ref đồng bộ giữ ownership tức thời, tránh closure state cũ làm bỏ sót lệnh dừng.
- Regression `nativeAssistantWorkHistoryScan.test.ts`: 43 assertions gồm source History, restore/no replay, queue một prompt, một cửa sổ 10 giây, xác nhận Có/Không, dừng mic và bỏ TTS cũ sau dismiss.
- Guard #323 SUCCESS tại commit `254c4918e0821b710de43f638f4831423f971990`: 11 nhóm Bun test PASS, 0 FAIL; toàn bộ Native JVM data-integrity guards PASS. Release #1499 đang chạy trên đúng commit, chờ signed APK/V2/package/version/artifact.
- Vẫn cần kiểm tra thực tế trên HONOR BRT-AN00: notification listener, TTS prompt, mic stop đúng 10 giây, nút Không, nền/khóa màn hình và process-death. CI source guards không thay thế kiểm thử thiết bị.
- **Giai đoạn 3 vẫn IN PROGRESS.**



## Cập nhật riêng tư History thông báo và Logcat — 26-12-2026

- `NotificationReaderService` chỉ ghi metadata vào Logcat (package/profile/notification ID, độ dài message, có/không sender); không ghi nội dung ngân hàng, số dư, số điện thoại hay tin nhắn. Nội dung thật vẫn được lưu History và TTS hoạt động như cũ.
- Cache native `recent_notifications_json` và `last_notification_spoken` tách khỏi `vl_bridge_prefs` sang `vl_notification_recent_private.xml`; migration chạy trước BridgeActivity/WebView và khi service record/read/replay. Chỉ xóa bản cũ sau commit + read-back; lỗi migration thì dùng file cũ để không mất History.
- Backup legacy và Android 12+ loại trừ file cache private mới; không loại trừ toàn bộ `vl_bridge_prefs.xml` vì file đó còn Reader/TTS/Quick Settings. Cache mới không backup, History hiển thị của app vẫn giữ nguyên.
- Regression: Logcat privacy 9 assertions; recent-cache migration 21; backup exclusions 27. Guard #338 SUCCESS tại commit `186e80fbf04d7dd7bb70beb50786754dd0cc588d`, 11 Bun groups PASS, 0 FAIL, toàn bộ Native JVM data-integrity guards PASS. Release #1514 đang chạy trên commit đó.
- **Rủi ro còn mở:** backup hệ thống có thể chạy sau update nhưng trước lần mở app đầu tiên, lúc đó `vl_bridge_prefs.xml` cũ có thể còn cache notification. Cần kiểm tra backup/restore thực tế và quyết định app-update migration hook; Logcat forensic trên HONOR/MagicOS cũng chưa được xác minh.
- **Giai đoạn 3 vẫn IN PROGRESS.**



## Thu hẹp cửa sổ backup cache thông báo sau cập nhật APK — 26-12-2026

- `BootCompletedReceiver` xử lý `MY_PACKAGE_REPLACED` trong worker `goAsync` và chạy `migrateLegacyRecentNotificationPrefs` trước khi hoàn tất broadcast; không phụ thuộc tùy chọn tự khởi động Assistant. MainActivity vẫn có fallback trước BridgeActivity/WebView.
- Migration chỉ xóa hai key notification cache cũ sau khi file private đã commit và read-back; lỗi vẫn dùng bản cũ để bảo toàn History. Backup rules loại trừ file cache private mới nhưng giữ mixed reader settings file để không mất Quick Settings/TTS.
- Guard #344 SUCCESS tại commit `6871893331a0ec4141a5514a19a404699a1dc613`: 17 assertion boot receiver, 23 migration, 9 Logcat privacy, 27 backup exclusions; 11 Bun groups PASS, 0 FAIL, toàn bộ Native JVM guards PASS.
- Release #1520 đang chạy trên commit này; chờ build signed APK, V2, package/version và artifact.
- Rủi ro còn lại: Android backup có thể bắt đầu trước khi worker hoàn tất hoặc migration thất bại; cần kiểm tra backup contents/restore thực tế trên Android/HONOR. Không loại trừ toàn bộ `vl_bridge_prefs.xml` vì chứa các cài đặt Reader/TTS/Quick Settings.
- **Giai đoạn 3 vẫn IN PROGRESS.**



## Chốt migration cache thông báo có rollback và giữ dữ liệu — 26-12-2026

- Nếu người dùng cài lại APK cũ rồi APK mới, cache cũ và cache private được merge, dedupe theo `uniqueKey`, sắp xếp theo timestamp và giữ tối đa 2.000 bản mới nhất. Không xóa legacy copy trước khi commit + read-back thành công.
- Nếu legacy JSON hỏng nhưng private cache hợp lệ, private cache tiếp tục là nguồn đọc; chuỗi legacy hỏng được giữ lại để phục hồi, không được phép che mất History hợp lệ.
- Guard #352 SUCCESS tại commit `7cfee1b5300e1c67844e1fcc2750c8e65cf6e0ba`: recent-cache migration 29 assertions; boot receiver 17; Assistant Work 43; Logcat privacy 9; backup exclusions 27; 11 Bun groups PASS, 0 FAIL; toàn bộ Native JVM data-integrity guards PASS.
- Release #1528 đang chạy trên source commit đó; chờ ký APK V2, package/version và artifact.
- **Giai đoạn 3 vẫn IN PROGRESS.**


## Củng cố ranh giới gọi điện và xác thực lệnh thoại — 26-12-2026

- Native phone helper đã bỏ nhánh `ACTION_CALL`; luôn mở `ACTION_DIAL`, kể cả khi thiết bị đã cấp CALL_PHONE. Người dùng xác nhận trong Assistant trước khi mở dialer và Android vẫn giữ bước xác nhận cuối.
- Thêm `nativeDialerConfirmationBoundary.test.ts`; cập nhật `nativePermissionScope.test.ts` để cấm hồi quy direct-call. Guard #365 SUCCESS tại source commit `9a0a0dd0a033200ddca1cd38463c1d839a679211`; các assertion source về HMAC Keystore, stripping command ngoài và default-assistant gate vẫn PASS.
- Đồng bộ lại security/parity docs: SEC-INTENT-01 đã được source-mitigate; chỉ đóng hoàn toàn sau companion-APK và default-assistant runtime trên HONOR/MagicOS. Cập nhật permission audit để không còn mô tả sai ACTION_CALL.
- Release #1541 được kích hoạt trên source commit `9a0a0dd0a033200ddca1cd38463c1d839a679211`; tại thời điểm ghi nhận vẫn đang chạy Gradle cache/build. Không coi là PASS cho tới khi ký V2, package/version và artifact đều xác minh.
- **Giai đoạn 3 vẫn IN PROGRESS:** cần kiểm thử thiết bị HONOR thật (voice/default assistant, permissions, restore/backup, widgets/tiles, media process-death, 20 mẫu hóa đơn và máy in), cùng các security/data availability gates còn OPEN trong audit. Không thay thế các bước này bằng CI source tests.


## Cập nhật package visibility — 26-12-2026

- Đã loại bỏ quyền rộng `QUERY_ALL_PACKAGES`. Danh sách app dùng intent query `MAIN/LAUNCHER` và package query cụ thể; các app người dùng có thể mở vẫn được PackageManager/LauncherApps trả về theo visibility policy của Android. Danh sách ứng dụng nhắn tin, media/maps, ngân hàng/e-wallet và dialer hệ thống có package entry tường minh.
- Giữ nguyên giao diện và luồng quét app, notification monitor, voice app-name lookup, app clone/work profile; chỉ thu hẹp phạm vi package Android cho phép nhìn thấy.
- Regression mới: `nativePackageVisibilityScope.test.ts` — 26 assertions. Chờ Guard/Release trên HEAD mới; chưa có kết quả runtime Android 11+/HONOR.
- **Giai đoạn 3 vẫn IN PROGRESS** cho tới khi kiểm tra visibility thực tế, quyền/backup/Keystore, và toàn bộ nghiệm thu thiết bị HONOR/MagicOS.


## Chặn lệnh thoại mở app khi thiếu tên — 26-12-2026

- `openAppByName()` trước đây cho phép chuỗi tìm kiếm rỗng đi vào phép so khớp `contains("")`; điều này có thể chọn và mở ứng dụng đầu tiên trong danh sách thay vì báo thiếu tên.
- Native bridge hiện chuẩn hóa yêu cầu trước khi quét; chuỗi rỗng sau chuẩn hóa bị từ chối ngay với `opened=false`, đồng thời bỏ qua nhãn ứng dụng rỗng. So khớp tên chính xác và không dấu vẫn giữ nguyên.
- Regression mới: `nativeVoiceOpenAppNameGuard.test.ts` — 8 assertions. Chờ Guard/Release trên HEAD mới.


## Khóa UID tài khoản khi lưu Google token — 26-12-2026

- NativeGoogleDrivePlugin từ chối lưu token khi UID được truyền lên rỗng hoặc khác UID Firebase Native đang đăng nhập. Gate chạy trước encrypt/staging/commit; cơ chế AES-GCM read-back, kiểm tra UID khi đọc và Drive/Calendar/People allowlist giữ nguyên.
- Regression `nativeGoogleDriveTokenVault.test.ts`: 22 assertions (thêm gate UID trước encrypt/staging). Chờ Guard/Release trên HEAD mới.


## Thu hẹp PII plaintext trong Room — 26-12-2026

- Native Room không còn ghi tên/số điện thoại khách từ đơn hàng và tên/số điện thoại/địa chỉ khách vào các cột summary/index plaintext ở những lần import hoặc CRUD mới. Các trường đó chỉ còn trong payload AES-GCM đã mã hóa; giá trị summary không bị xóa nếu cặp IV/ciphertext chưa đầy đủ.
- Khi mở DB hiện hữu, Room duyệt các hàng cũ có summary PII và ciphertext. Chỉ sau khi Keystore decrypt thành công, JSON ID cùng mọi trường PII phải khớp chính xác summary đang lưu, callback mới xóa các cột summary đó trong cùng một transaction. Ciphertext thiếu, sai, key mất hoặc payload không khớp thì giữ nguyên hàng, không phá dữ liệu.
- Customer DAO chuyển sang sắp xếp theo ID vì cột tên đã được làm rỗng; payload đầy đủ vẫn được decrypt để cấp dữ liệu cho UI. Schema vẫn version 2, không destructive migration.
- Regression mới: `nativeRoomPiiPrivacy.test.ts` và JVM `NativeRoomPiiProjectionTest`; Guard/Release mới phải xanh trước khi chấp nhận source change.
- Đây là source mitigation. DB backup cũ, raw pre-Room archive và các hàng không thể xác minh do Keystore/ciphertext lỗi vẫn là rủi ro; cần forensic backup/restore và kiểm tra trực tiếp trên Android/HONOR trước khi đóng SEC-PII-DB-01.


## Ràng buộc Google API request theo UID lúc bắt đầu — 26-12-2026

- NativeGoogleDrivePlugin chụp UID Firebase khi JavaScript gọi API, trước khi xếp request vào hàng đợi Drive/Calendar/People. Khi thực thi, token phải cùng UID đã chụp và UID Firebase hiện tại; đổi tài khoản trong lúc chờ sẽ trả AUTH_REQUIRED thay vì dùng nhầm token tài khoản mới cho dữ liệu cũ.
- UID được kiểm tra lại trước gắn Authorization, trước gửi body và trước nhận response. Regression `nativeGoogleDriveTokenVault.test.ts`: 27 assertions. Còn cần test runtime đổi tài khoản khi Drive backup/Calendar/Contacts đang chạy.


## Siết authority URL của Google API bridge — 26-12-2026

- NativeGoogleDrivePlugin tiếp tục chỉ chấp nhận đúng host HTTPS Google đã allowlist, đồng thời từ chối URL có port khác 443, user-info hoặc fragment trước khi gắn bearer token.
- Giữ nguyên endpoint Drive/Calendar/People hiện có; regression `nativeGoogleDriveTokenVault.test.ts` tăng lên 36 assertions.


## Tuần tự hóa thao tác Google token vault — 26-12-2026

- Các thao tác save/read/clear token được đồng bộ để không chồng lấn vùng staging dùng chung. Sau khi ciphertext xác minh đúng, dữ liệu publish dùng expiry và UID cục bộ đã xác minh, không đọc lại metadata staging có thể đã bị request khác ghi đè.
- Giữ nguyên AES-GCM/Keystore, UID gate và Drive/Calendar/People API. Regression `nativeGoogleDriveTokenVault.test.ts`: 38 assertions.


## Khóa UID ở NativeDataMigrationPlugin — 26-12-2026

- Native Room sync trước đây chỉ kiểm tra UID không rỗng rồi dùng làm partition key; JavaScript có thể truyền UID khác. Plugin hiện lấy UID trực tiếp từ FirebaseAuth Native và chỉ cho phép sync/đọc/import/snapshot khi UID caller trùng chính xác user đang đăng nhập.
- Nếu FirebaseAuth không có user hoặc UID không khớp, plugin từ chối trước khi truy cập Room. `openNativeShell` giữ nguyên lớp kiểm tra UID độc lập; DAO vẫn tiếp tục thêm điều kiện `WHERE uid = :uid` cho toàn bộ thao tác.
- Regression `nativeDaoUidIsolation.test.ts` tăng thêm 4 assertion cho ranh giới UID Native.


## Mã hóa bản sao payload Room cũ còn plaintext — 26-12-2026

- Khi Room mở DB, app quét `native_records`, `native_staging_records`, `native_orders`, `native_customers` và `native_inventory` để xử lý các `payloadJson` plaintext còn sót từ phiên bản cũ.
- Chỉ xóa bản plaintext sau khi mã hóa bằng alias Room Keystore hiện có và decrypt/read-back khớp chính xác; nếu hàng đã có ciphertext thì chỉ xóa mirror khi decrypt hiện tại khớp chính xác. Cặp IV/ciphertext thiếu một nửa, key không tồn tại, dữ liệu quá lớn hoặc mismatch đều giữ nguyên nguồn cũ.
- Migration không tạo lại Keystore alias, không đổi Room schema, không rewrite payload nghiệp vụ, và giữ nguyên ID/UID/chunk/order/inventory. Cùng transaction với điều kiện cập nhật đối chiếu lại giá trị cũ.
- Regression `nativeRoomPiiPrivacy.test.ts` tăng lên 42 assertions; chờ Guard/Release mới.


## Chỉ khởi tạo Room key khi DB chưa có ciphertext nào — 26-12-2026

- Bổ sung kiểm tra trước khi migrate: chỉ được phép tạo Room Keystore alias mới khi cả năm bảng payload đều chưa có IV hoặc ciphertext. Nếu phát hiện bất kỳ ciphertext nào, mọi payload plaintext cũ chỉ được mã hóa bằng alias đang tồn tại; thiếu/mất alias sẽ giữ nguyên bản gốc và không tạo key thay thế.
- Cách này vẫn nâng cấp được database đời cũ hoàn toàn plaintext, đồng thời không làm ciphertext hiện có mất khả năng giải mã sau restore hoặc mất Keystore.
- Regression `nativeRoomPiiPrivacy.test.ts`: 45 assertions.


## Chuyển bản chụp DB trước Room vào bộ nhớ riêng tư — 26-12-2026

- Các bản chụp DB/WAL/SHM/Journal mới được lưu dưới `files/VILUONG_BUSINESS_DB_BACKUP` trong internal app storage, không còn ghi mới vào `Android/data/.../Download`. Thư mục này tiếp tục bị loại khỏi Android cloud backup và device transfer.
- Chia sẻ vẫn dùng FileProvider cấp quyền đọc tạm thời qua system Sharesheet; không mở quyền truy cập rộng. Các archive cũ ở external-files path được giữ nguyên, không di chuyển hoặc xóa.
- Regression `nativePreRoomBackupArchiveSafety.test.ts` tăng lên 11 assertions, xác nhận internal path, FileProvider và backup exclusions.


## Chặn tạo lại Room key khi ciphertext đã tồn tại — 26-12-2026

- Đường mã hóa mặc định `NativePayloadCipher.encrypt()` hiện chỉ dùng alias đang tồn tại; không tự tạo alias mới nếu khóa cũ mất hoặc database được phục hồi thiếu Keystore.
- Mọi đường ghi snapshot/staging/đơn hàng/khách hàng/kho đều lấy quyết định từ Room: chỉ cho phép khởi tạo alias khi không có bất kỳ IV/ciphertext nào trong năm bảng payload. Khi đã có ciphertext hoặc không đọc được trạng thái DB, chỉ dùng existing-key path và fail-closed.
- Điều này ngăn thao tác lưu mới vô tình tạo khóa thay thế làm các bản ghi mã hóa cũ tiếp tục không đọc được. Regression `nativeRoomPiiPrivacy.test.ts` khóa policy này cùng các parser/CRUD chính.


## Thu gọn quyền gọi điện và SMS — 26-12-2026

- Gỡ hai quyền `CALL_PHONE` và `SEND_SMS`; gọi điện dùng system dialer, SMS dùng system composer nên app không cần tự gọi hoặc tự gửi.
- Bridge `sendSms` cũ giữ nguyên tên cho tương thích nhưng chuyển sang `ACTION_SENDTO`, trả `sent=false` / `composerOpened=true`; user bấm Gửi trong app SMS mới gửi.
- Không xóa các luồng tìm số liên hệ, xác nhận cuộc gọi hoặc soạn tin nhắn. Guard phải xác nhận không có SmsManager/direct ACTION_CALL.


## Đồng bộ Android Auto Backup với Room Keystore — 26-12-2026

- Loại đúng bốn file Room `viluong_business_native.db`, `-wal`, `-shm`, `-journal` khỏi Android cloud backup và device-to-device transfer. Ciphertext AES-GCM phụ thuộc alias Android Keystore trên thiết bị nguồn; sao chép file DB mà không có alias không tạo ra bản restore dùng được.
- Không tắt Android backup toàn app: shared preferences không chứa secret vẫn được sao lưu; các database không liên quan cũng không bị loại. Dữ liệu nghiệp vụ cần chuyển máy/khôi phục dùng bản JSON snapshot Google Drive hoặc bản backup người dùng chủ động xuất.
- Regression `nativeBackupCredentialExclusion.test.ts` xác nhận bốn file Room bị loại ở cả legacy backup, cloud backup và device transfer, trong khi không exclude toàn bộ database domain.
- Cần thử restore thực tế trên máy HONOR sạch để xác nhận app nạp snapshot Google Drive sau cài đặt và không dựa vào SQLite ciphertext từ OS backup.


## Trạng thái kiểm soát bảo mật sau các sửa đổi mới — 26-12-2026

- **Đã có source mitigation + Guard:** Room summary PII chỉ được làm rỗng sau khi decrypt và đối chiếu payload; legacy `payloadJson` trong năm bảng Room được mã hóa/read-back; key mới chỉ khởi tạo khi DB chưa có ciphertext; Room bridge khóa UID theo FirebaseAuth Native.
- **Đã có source mitigation + Guard:** loại bỏ `QUERY_ALL_PACKAGES`, `CALL_PHONE`, `SEND_SMS`; giữ MAIN/LAUNCHER + package query tường minh; gọi qua ACTION_DIAL, SMS qua ACTION_SENDTO; Android backup loại đúng Room DB cùng sidecars vì Keystore key không portable.
- **Còn OPEN:** backup/restore forensic trên Android/HONOR; dữ liệu cũ trong WebView localStorage/LevelDB/archive; Keystore recovery/re-auth khi chuyển thiết bị; cleartext browser/LAN; OAuth scope/account-switch; QUICKBOOT/foreground limits; toàn bộ nghiệm thu thiết bị và máy in thật.
- Launcher không đổi: `MainActivity` vẫn là entrypoint. Giai đoạn 3 tiếp tục IN PROGRESS tới khi cổng runtime trên thiết bị thật được nghiệm thu.


## Khóa scope OAuth Google theo tính năng và giới hạn tuổi token — 26-12-2026

- Scope Google được khóa thành đúng năm mục: `drive.file` cho file backup do app tạo/chọn, `calendar.events` cho sự kiện, `contacts` cho People API tìm/tạo liên hệ, `userinfo.email` và `userinfo.profile` cho nhận diện tài khoản. Không xin full Drive, full Calendar hoặc Gmail.
- Native Google token vault giới hạn thời gian lưu token từ 60 giây đến tối đa 3.600 giây, bất kể caller truyền giá trị nào; đọc token vẫn kiểm tra hạn và UID Firebase hiện hành.
- Regression mới `nativeGoogleOAuthScope.test.ts` — 8 assertions; `nativeGoogleDriveTokenVault.test.ts` tăng lên 40 assertions. Consent, thu hồi, account-switch và People API trên HONOR vẫn cần runtime test.


## Tách Test 10x của Dashboard Native khỏi WebView — 26-12-2026

- Nút Test 10x lấy thông báo gần nhất từ `NotificationReaderService.getStoredRecentNotifications(...)`, dựng fallback theo app/người gửi/nội dung như Web rồi gọi trực tiếp `NotificationReaderService.replayLastNotificationTenTimes(...)`; service tiếp tục đưa nội dung vào `AudioCoordinator.replayNotificationBatchTenTimes(...)`.
- Không thêm SpeechRecognizer, TTS engine hoặc queue mới; Notification Reader vẫn chỉ đọc thông báo, tách biệt Assistant Work.
- Regression `nativeOverviewNavigationParity.test.ts` xác nhận đường gọi Native trực tiếp, không phụ thuộc WebView event, và vẫn dùng AudioCoordinator hiện tại.
- Nút cập nhật thời tiết vẫn gọi forecast pipeline hiện hữu qua WebView event vì native widget chỉ chiếu snapshot đã xác minh; chưa tự tạo weather client/API thứ hai.


## Rà soát tiếp Giai đoạn 3 — 28-12-2026

- HEAD được rà soát: `545e78ad47ffdb2745b71524ab90cd4c522a56db` trên `fix/video-player`.
- Đối chiếu lại `DATA_COVERAGE_AUDIT.md`: phần Native Settings restore phục hồi `classification` và `clearedHabitKeys` đã có trong `handleApplyFullRestoreSnapshot()`; `tests/nativeSettingsRestoreContract.test.ts` đã khóa thứ tự Room-read → Room-write → Room-read-back → cập nhật localStorage/React và kiểm tra partial restore. Không cần tạo bản vá trùng lặp cho lỗi đã được xử lý.
- Native Settings restore hiện hợp nhất bản sao partial với Room hiện tại, tôn trọng deletion markers, đồng bộ Room trước, đọc lại dữ liệu đã commit rồi mới áp dụng React state. Cần kiểm thử lỗi thực tế tại từng điểm ghi/đọc và restore trên thiết bị.
- Các workflow mới nhất tại HEAD này: Native Data Guard #1762, Build Android APK #2482, Media3 Emulator #89 đều đang `queued` tại thời điểm rà soát; chưa được tính PASS.
- **Cổng còn mở của Giai đoạn 3:** cài mới/nâng cấp trên HONOR; khôi phục Google Drive trên máy sạch và chuyển thiết bị; kiểm thử UID A/B; Keystore mất/invalidated; OAuth account-switch/expiry; quyền nền, mic/TTS/Notification Listener; tile/widget; 20 mẫu hóa đơn và máy in thực; Media3 sau process death; forensic dữ liệu localStorage/LevelDB/archive cũ.
- Không có thiết bị HONOR/ADB trong phiên rà soát này, vì vậy không ghi nhận kiểm thử vật lý hoặc nghiệm thu runtime.
- Giữ nguyên MainActivity/Capacitor/WebView song song; không thay launcher, không đổi package, không xóa đường lui React. Giai đoạn 3 vẫn **IN PROGRESS**.
