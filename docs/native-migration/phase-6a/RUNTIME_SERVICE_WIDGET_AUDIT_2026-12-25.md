# Giai đoạn 6A — Audit dịch vụ nền, Notification Reader, Voice Recognition và Widgets

- Ngày: 2026-12-25 (UTC+7)
- Repo: `tranviluong8800/1-update-` · Branch: `fix/video-player`
- HEAD snapshot ban đầu: `966271167e46921bb7480df7cec7c0043378aeb3`\n- HEAD tái xác minh: `06f95a99a416232fe8f3f20737d027c79fe2e8ad`
- Main đối chiếu: `c9d42e2216c77ae5a2c6389e4bc275c280d33fb8`
- Phạm vi: static source audit; không thay đổi mã nguồn nghiệp vụ.
- Phối hợp: Giai đoạn 3/5 đang chạy. 6A chỉ đọc source và ghi hồ sơ độc lập, không sửa file code có thể đang thuộc hai giai đoạn kia.

## Kết quả chính

| ID | Mức độ | Trạng thái | Kết luận |
|---|---:|---|---|
| NOTIF-01 | P1 | CONFIRMED | Notification từ Android vẫn chạy bộ phân tích prompt tạo đơn trong App.tsx dù đã đánh dấu source=native. |
| VOICE-01 | P1 | CONFIRMED STATIC PATH | onStopListening hủy command recognizer và invalidate session, có thể làm mất transcript của phiên vừa stop. |
| WIDGET-01 | P2 | CONFIRMED | Hủy lịch weather chỉ đếm provider chính, bỏ qua bốn provider phụ đã đăng ký trong Manifest. |
| WIDGET-02 | P3 | CONFIRMED STATIC PATH | Mỗi provider onUpdate gọi refreshWeather toàn cục, làm refresh lại tất cả provider đã đăng ký; cần đo số lần redraw thực tế. |
| NOTIF-02 | P3 | TEST REQUIRED | Native và JS đều dedupe trong cửa sổ 3 giây; cần test notification hợp lệ giống hệt liên tiếp. |
| VOICE-02 | P2 | REVIEW REQUIRED | Lệnh stop/cancel của RecognitionService tác động recognizer toàn cục, chưa gắn request ownership. |

---

## 1. NOTIF-01 — Native notification vẫn kích hoạt Assistant Work prompt

**P1 · Đã xác nhận bằng source flow**

### Bằng chứng

1. `NotificationReaderService.onNotificationPosted()` ghi lịch sử, gọi `ViLuongBridgePlugin.emitNotificationEvent(..., willSpeakNative, ...)`, rồi enqueue nội dung TTS qua `AudioCoordinator.enqueueNotificationSpeech()`.
2. Listener `nativeNotification` trong `src/App.tsx` gọi `handleIncomingNotificationRef.current(...)` với `source: 'native'` và `skipJsTts: Boolean(payload?.spokenByNative)`.
3. `handleIncomingNotification()` vẫn gọi `analyzeNotificationForProactivePrompt(...)` vô điều kiện, kể cả với `source === 'native'`.
4. `skipJsTts` chỉ chặn TTS thông báo thông thường ở biến `shouldSpeak`; nó không chặn nhánh proactive:
   - Khi `canVoiceNow` đúng, `proactiveCandidate.speechPrompt` vẫn được đưa vào `audioTaskManager.enqueueOrSpeakNotification()`.
   - `activeProactiveVoiceSuggestion` vẫn được thiết lập.
   - Với nhóm `bank_transfer` hoặc `deposit_debt`, native event vẫn đủ điều kiện hiển thị capsule có action `Tạo đơn máy`.

### Tác động

Notification Reader ở native service đã bỏ phần tự tạo order prompt, nhưng sự kiện native vừa gửi sang JavaScript vẫn khởi chạy proactive analysis. Như vậy ranh giới Notification Reader / Assistant Work chưa được tách toàn bộ. Một thông báo native có thể vừa được đọc, vừa kích hoạt câu hỏi tạo đơn hoặc capsule/action tạo đơn.

### Hướng xử lý khi Giai đoạn 3/5 bàn giao

- Đường `source: 'native'` chỉ ghi History và cập nhật trạng thái đọc; không trực tiếp gọi proactive analyzer.
- Assistant Work có luồng riêng quét các entry đã ghi trong History rồi mới quyết định mở prompt.
- Giữ nguyên proactive analyzer, nhóm nhận diện, action tạo đơn, lưu khách và nhắc việc; chỉ chuyển trigger sang Assistant Work.
- Không xóa chức năng.

### Test bắt buộc

- Notification ngân hàng có nội dung chuyển tiền/đặt cọc máy ở foreground và background.
- Zalo/Messenger có nội dung xác nhận cọc/thanh toán máy.
- Notification Reader chỉ đọc theo cấu hình; không tự mở prompt/capsule tạo đơn.
- Assistant Work chỉ hỏi sau khi quét History và xác định đúng entry.
- Không phát trùng TTS khi native đã gửi `spokenByNative=true`.

### Điểm tham chiếu

- `android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java` — `onNotificationPosted()`, khoảng dòng 1835–1870.
- `src/App.tsx` — listener khoảng dòng 1985–2020; `handleIncomingNotification()` khoảng dòng 3918–4031; `shouldSpeak` khoảng dòng 4058–4072.
- `src/services/proactiveNotificationAssistant.ts` — `analyzeNotificationForProactivePrompt()`.

---

## 2. VOICE-01 — onStopListening đang hủy phiên thay vì chờ kết quả nhận dạng

**P1 · Đã xác nhận bằng source flow; cần runtime test trên HONOR**

### Bằng chứng

- `ViLuongRecognitionService.onStopListening()` gọi `AudioCoordinator.stopCommandRecognition()`.
- `stopCommandRecognitionInternal(false)` tăng `commandSessionCounter`, đặt `commandMicBusy=false`, destroy `activeRecognizer` khi đang `COMMAND_LISTENING` và chuyển mic mode về `IDLE`.
- Trong `startSystemRecognitionBridge()`, callback `onResults()` kiểm tra session ID; khi counter đã tăng, callback phiên cũ bị đánh dấu stale và không chuyển kết quả tới `RecognitionService.Callback.results()`.

### Tác động

Android định nghĩa `RecognitionService.onStopListening()` là yêu cầu dừng thu âm và nhận dạng phần lời đã thu được. `SpeechRecognizer.stopListening()` cũng dừng thu nhưng vẫn nhận dạng dữ liệu đã ghi; caller phải đợi `onResults` hoặc `onError`.

Code hiện gọi đường cleanup/cancel, invalidate session và destroy recognizer trước khi kết quả được chuyển tiếp. Vì vậy thao tác Stop bình thường có nguy cơ làm mất transcript.

Tài liệu Android:
- https://developer.android.com/reference/android/speech/RecognitionService#onStopListening(android.speech.RecognitionService.Callback)
- https://developer.android.com/reference/android/speech/SpeechRecognizer#stopListening()

### Hướng xử lý khi bàn giao

- Tách stop-listening (kết thúc thu âm, giữ session để nhận kết quả), cancel (hủy hẳn), destroy (cleanup sau khi kết thúc).
- Stop-listening gọi `activeRecognizer.stopListening()`, giữ session ID tới `onResults`/`onError`.
- Cancel mới invalidate session và destroy recognizer.
- Vẫn dùng duy nhất `SpeechRecognizer` của `AudioCoordinator`; không tạo engine mic thứ hai.

### Test bắt buộc

1. Mở Android Default Digital Assistant, nói tiếng Việt rồi nhấn Stop.
2. Xác nhận caller nhận `results()`, không bị timeout/error do session bị hủy.
3. Xác nhận Cancel hủy ngay và không trả transcript cũ.
4. Test start → stop → start → cancel; kết quả phiên cũ không lọt vào phiên mới.
5. Lặp lại trên HONOR MagicOS và Android emulator/API tương thích.

### Điểm tham chiếu

- `ViLuongRecognitionService.java`: `onCancel()`, `onStopListening()`.
- `AudioCoordinator.java`: `stopCommandRecognitionInternal()`, `startSystemRecognitionBridge()`.

---

## 3. WIDGET-01 — Gỡ một loại widget có thể hủy lịch cập nhật của loại khác

**P2 · Đã xác nhận bằng source flow**

### Bằng chứng

`WeatherCalendarWidgetProvider.cancelWeatherRefreshIfNoWidgets()` chỉ đếm instance của `WeatherCalendarWidgetProvider.class`. Trong Manifest chỉ có năm AppWidgetProvider được đăng ký; cả năm onDisabled đều gọi hàm này:

1. `WeatherCalendarWidgetProvider`
2. `SplitGlassWeatherWidgetProvider`
3. `HeroCenterWeatherWidgetProvider`
4. `UltraClearWeatherWidgetProvider`
5. `HorizonWeatherWidgetProvider`

`FlipClockWeatherWidgetProvider` có Java class và XML metadata nhưng không có receiver entry trong Manifest nên Android không đăng ký nó như một widget provider; không tính nó vào danh sách onDisabled thực tế.

Nếu widget WeatherCalendar chính đã bị gỡ nhưng vẫn còn một trong bốn provider phụ, callback onDisabled của provider phụ vẫn thấy legacyCount == 0 và hủy PendingIntent định kỳ.

### Tác động

Widget khác còn trên màn hình chính có thể ngừng nhận refresh định kỳ cho tới khi có sự kiện khác schedule lại.

### Hướng xử lý khi bàn giao

Trước khi hủy alarm, cộng tổng instance của cả năm provider đã đăng ký; chỉ hủy khi tổng bằng 0. Giữ nguyên action, request code và cơ chế PendingIntent.

### Test bắt buộc

- Tạo instance cho cả năm provider đã đăng ký; gỡ WeatherCalendar chính khi provider phụ còn instance; alarm vẫn phải còn.
- Gỡ instance cuối cùng ở bất kỳ trong năm provider đã đăng ký; alarm mới được hủy.
- Thêm lại widget; lịch định kỳ được đăng ký lại.

### Điểm tham chiếu

- `WeatherCalendarWidgetProvider.java` — `cancelWeatherRefreshIfNoWidgets()`.
- Bốn provider phụ đã đăng ký — `onDisabled()`. FlipClock class không được đăng ký trong Manifest.

---

## 4. WIDGET-02 — onUpdate redraw widget lặp

**P3 · Đã xác nhận bằng source flow**

- Cả bốn provider phụ SplitGlass, HeroCenter, UltraClear và Horizon đều gọi `refreshWeather(context)` trong onUpdate; WeatherCalendar provider cũng gọi refreshWeatherAsync(context).
- `refreshWeather()` → `refreshWeatherAsync()` → `refreshAll(context)`, tức mỗi callback provider redraw tất cả instance của năm provider đã đăng ký.
- Nếu Android gửi callback APPWIDGET_UPDATE riêng cho từng provider trong cùng một chu kỳ, mỗi callback lại refresh toàn bộ nhóm; đây là đường redraw dư thừa cần đo runtime. FlipClock class chưa được đăng ký nên onUpdate của nó không được Android gọi.

**Tác động:** callback của bất kỳ provider nào cũng render lại toàn bộ widget family; nhiều callback trong một chu kỳ có thể lặp cùng một số updateAppWidget. Chưa có runtime counter để định lượng.

**Hướng xử lý:** mỗi onUpdate chỉ chọn một đường refresh toàn cục hoặc refresh đúng provider/ID. Không gọi đồng thời refresh riêng và refresh toàn bộ trong cùng lượt.

**Test:** đếm số lần render/updateAppWidget cho từng ID khi nhận ACTION_APPWIDGET_UPDATE; xác nhận không có redraw lặp do hai đường refresh.

---

## 5. NOTIF-02 — Hai lớp dedupe 3 giây

**P3 · Cần test**

- Android `NotificationReaderService`: `DEDUPE_WINDOW_MS = 3000`, key theo profile/package/notification ID/message.
- JavaScript `nativeNotification` listener: `recentSigMap` riêng, cũng 3000ms, key theo profile/package/notification ID/sender/message.

Hai lớp gần giống nhưng không hoàn toàn cùng key. Cần test ứng dụng chat tái sử dụng notification ID và gửi hai tin giống hệt sát nhau; không được bỏ nhầm notification hợp lệ. Không tự ý bỏ dedupe trước khi có bằng chứng.

---

## 6. Trạng thái kiểm toán 6A

| Nhóm | Trạng thái sau static audit | Điều kiện để PASS |
|---|---|---|
| A07 — Mic ownership/recognition | FAIL tại system RecognitionService stop path | Tách stop/cancel, kiểm tra một engine và callback ownership |
| A08 — Notification Reader/TTS | FAIL tại ranh giới Reader ↔ Assistant Work | Native event chỉ log/đọc; Assistant Work xử lý History riêng |
| A11 — Widget/Quick Settings | FAIL tại alarm lifecycle; redraw có dư thừa; FlipClock chưa đăng ký | Test đủ 5 provider đã đăng ký, quyết định scope FlipClock, giữ alarm khi còn widget |
| A10 — Runtime permissions/services | BLOCKED | Test cấp/từ chối/thu hồi quyền và reboot trên HONOR |
| A13 — Performance | IN_PROGRESS | Đo redraw, startup, ANR/CPU/RAM trên thiết bị |
| A16 — Regression | BLOCKED | Chạy regression sau khi Giai đoạn 3/5 bàn giao |

Không mục runtime/HONOR nào được đánh dấu PASS chỉ bằng static source review.

## 7. Phối hợp và bước tiếp theo

- Không sửa source trong audit này vì Giai đoạn 3/5 còn đang thay đổi cùng nhánh.
- Không sửa `App.tsx`, `NotificationReaderService.java`, `ViLuongRecognitionService.java`, `AudioCoordinator.java` hoặc widget providers trong lượt này.
- Khi Giai đoạn 3/5 bàn giao, đối chiếu lại HEAD/diff rồi chuyển NOTIF-01, VOICE-01, WIDGET-01 tới đúng cụm phụ trách; sửa theo cụm và chạy Release.
- Sau khi có APK, test trên HONOR: Default Digital Assistant, quyền mic/notification, DND, widget lifecycle, TTS và phát nhạc nền.
- Không merge `main`; không thay package/signing/Firebase/Drive/API keys; không xuất ZIP.


## 8. Tái xác minh tại HEAD 06f95a9 — 25-12-2026

- Native Assistant/Settings Compose đã có; History/Notifications controls/actions được mở rộng; Invoice screen đã thêm; Sales mới bổ sung ảnh/video kho. Những cải tiến UI không tự đóng findings dịch vụ.
- NOTIF-01: còn đúng; native service chỉ đọc/log/emit, App.tsx vẫn phân tích proactive cho `source=native`.
- VOICE-01: còn đúng; RecognitionService onStopListening và onCancel cùng gọi stopCommandRecognition.
- WIDGET-01: còn đúng; cancel routine chỉ count provider chính dù 5 provider phụ cũng gọi.
- WIDGET-02: OPEN chờ runtime counter; không tự đánh dấu PASS từ workflow.
- NOTIF-02: chờ test notification ID reuse và hai thông báo hợp lệ giống nhau.
- CI #964 SUCCESS trên commit trước đó; run #965 tại HEAD 06f95a9 đang chạy. Không có test source tự động hoặc kiểm thử HONOR đã xác minh.
- Không sửa App.tsx, NotificationReaderService, RecognitionService, AudioCoordinator hay widget providers trong lượt này.


## 9. Tái kiểm tra manifest/widget inventory tại HEAD 4d47150 — 25-12-2026

- Toàn bộ repository tree chỉ có một AndroidManifest.xml trong source app: android/app/src/main/AndroidManifest.xml.
- Manifest khai báo đúng năm widget receivers: WeatherCalendarWidgetProvider, SplitGlassWeatherWidgetProvider, HeroCenterWeatherWidgetProvider, UltraClearWeatherWidgetProvider và HorizonWeatherWidgetProvider.
- FlipClockWeatherWidgetProvider.java cùng flip_clock_weather_widget_info.xml/layout/preview tồn tại nhưng không có receiver entry hoặc metadata reference trong Manifest. Android AppWidget docs yêu cầu khai báo AppWidgetProvider subclass trong Manifest với APPWIDGET_UPDATE intent-filter và provider metadata; do đó FlipClock hiện không xuất hiện như provider độc lập.
- BootCompletedReceiver gọi getAppWidgetIds(FlipClockWeatherWidgetProvider.class), nhưng vì không đăng ký, danh sách ID sẽ rỗng; refreshFlipClockWidgets() cũng return sớm. Không tính FlipClock là widget thứ sáu đang hoạt động.
- WIDGET-03: ORPHANED IMPLEMENTATION / P2 / SCOPE DECISION. Nếu FlipClock là sản phẩm cần cung cấp thì thiếu manifest registration; nếu không còn là yêu cầu thì class/XML/layout là code mồ côi cần chủ sở hữu quyết định. Không tự thêm Manifest entry trong 6A.
- WIDGET-01 chỉ xét năm provider thật đã đăng ký; WIDGET-02 là duplicate global refresh static path, cần đếm updateAppWidget trên HONOR để biết mức độ thực tế.
