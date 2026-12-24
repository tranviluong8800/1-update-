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



## Giai đoạn 1 — kiểm kê và nền dữ liệu Native (đang thực hiện)

### Kiểm kê storage đã xác định trong mã nguồn

**Dữ liệu nghiệp vụ chính**
- `vl_orders`: đơn hàng; có mã đơn, thông tin khách, sản phẩm, giá trị, tiền cọc, phí vận chuyển, các phương thức thanh toán, số còn lại, ngày giao, bảo hành, ghi chú và trạng thái.
- `vl_customers`: khách hàng; có thông tin liên hệ, đơn gần nhất, tổng chi tiêu, công nợ và số đơn.
- `vl_inventory`: kho; có tên, giá, số lượng, ảnh/video, năm sản xuất, bảo hành, tình trạng và ngày tạo.
- `vl_settings`, `vl_saved_bank`, `vl_monitored_apps`, `vl_notifications`, `vl_notification_logs`, `vl_chat_messages`, `vl_pending_sync_orders`, `vl_weather_snapshot`.

**Dữ liệu hỗ trợ tính năng**
- `vl_learned_habits`, `vl_cleared_habit_keys`, `vl_calendar_reminders`, `vl_classification_config`.
- `vl_api_key_manager_v1`, `vl_service_api_keys_v1`, `vl_media_volume_sot_v1`.
- `vl_app_error_history_v1`, `vl_customer_inquiries_v1`, `vl_proactive_notifs_v1`.
- `vl_local_backup_files`, `vl_order_draft`.
- `vl_web_saved_pages_v1`, `vl_web_desktop_mode_v1`, `vl_web_ad_block_enabled_v1`, `web_auto_translate_vi`, `vl_assistant_bubble_pos_v1`.
- `vl_shop_location_v1`, `vl_gps_permission_granted_v1`, `vl_public_lookup_cache_v1`, `vl_osm_public_cache_v1`.
- `vl_mini_browser_history_v1`, `vl_mini_browser_custom_sources_v1`, `vl_media_quality_preferences_v1`.
- `vl_saved_bt_printer`, `vl_saved_wifi_printer_v1`, `vl_invoice_template_v1`, `vl_invoice_fields_v1`.
- Session-only UI keys: `vl_active_tab`, `vl_login_deferred_session`; the order draft also has a sessionStorage copy.
- `vl_web_saved_pages_v1`, `vl_web_desktop_mode_v1`, `vl_web_ad_block_enabled_v1`, `web_auto_translate_vi`, `vl_assistant_bubble_pos_v1`.

**Trạng thái phiên và định danh — không đưa vào dữ liệu nghiệp vụ Room**
- Session: `vl_active_tab`, `vl_login_deferred_session` và bản nháp session.
- Google/Firebase global: `vl_google_profile_v1`, `vl_google_access_token_v1`, `vl_google_token_expiry_v1`, `vl_firebase_web_config_v1`, Firebase internal keys, `__vl_active_user_scope_v1`, `__vl_legacy_user_data_migrated_v1`.
- Các bản ghi user-scoped được phân vùng bằng UID Firebase theo tiền tố `__vl_user__<uid>__`; dữ liệu tài khoản khác không được nhập vào snapshot của UID đang đăng nhập.
- API key và cấu hình dịch vụ vẫn là dữ liệu ứng dụng cần bảo toàn; payload được mã hóa AES-GCM bằng khóa Android Keystore khi lưu Room.

### Phát hiện quan trọng về bản sao lưu hiện tại

Hàm `collectLocalDatabase()` của Google Drive hiện đưa các nhóm chính như đơn hàng, khách hàng, kho, cài đặt, tài khoản ngân hàng, ứng dụng theo dõi, thông báo, chat, thói quen, lịch nhắc và cấu hình phân loại vào snapshot. Tuy nhiên, một số storage key tồn tại trong ứng dụng nhưng chưa nằm trong định dạng snapshot hiện tại, gồm nhật ký thông báo, pending sync, thời tiết, API key/service key, lịch sử lỗi, inquiry, proactive notifications, media volume, bản nháp đơn, dữ liệu trang Web đã lưu, thiết lập vị trí cửa hàng/GPS, máy in, mẫu hóa đơn, chất lượng media, lịch sử/trình duyệt và cache tra cứu. Phải xử lý tương thích backup/restore ở giai đoạn Google Drive; không tự ý đổi định dạng backup hiện có trong giai đoạn 1.

### Room schema đã thêm trên nhánh phát triển

- `native_records`: bản sao đầy đủ theo cặp UID + storage key; giữ nguyên chuỗi JSON gốc để không làm mất trường ít dùng hoặc trường mới.
- `native_orders`, `native_customers`, `native_inventory`: bảng có cột chỉ mục cho dữ liệu nghiệp vụ chính; mỗi hàng vẫn giữ payload JSON đầy đủ đã mã hóa.
- `native_staging_records`: nhận dữ liệu theo lô; chưa đụng dữ liệu Room đã xác nhận cho đến khi hoàn tất.
- `native_migration_state`: UID, phiên bản schema, tổng bản ghi, số đơn/khách/kho, checksum và trạng thái xác minh.
- Room schema hiện ở version 2; migration 1→2 giữ nguyên dữ liệu từ các build thử nghiệm Room version 1 (cả dạng JSON cũ và payload đã mã hóa/chia chunk), không drop dữ liệu nghiệp vụ.
- Payload được mã hóa AES-GCM bằng Android Keystore; Room chạy trên executor riêng, không chạy truy vấn DB trên UI thread.
- Chuyển dữ liệu theo lô 48 KB; từng giá trị lớn (ví dụ ảnh nhúng) được chia chunk 12.000 ký tự, mã hóa AES-GCM bằng Android Keystore, ghép lại Native-side rồi mới xác minh checksum.
- Kiểm tra thiếu/trùng chunk; nếu lô không đầy đủ hoặc JSON nghiệp vụ sai định dạng thì dừng trước transaction, không thay snapshot Room đã xác nhận.
- Xác minh checksum và so sánh lại toàn bộ key/value. Các bảng nghiệp vụ còn so sánh số lượng với ba danh sách cũ.
- Dữ liệu WebView gốc không bị xóa. Launcher và nguồn dữ liệu đang dùng chưa được chuyển sang Room ở giai đoạn này.

### Tiêu chí nghiệm thu giai đoạn 1

1. Hoàn tất kiểm kê storage key và trường dữ liệu.
2. Room compile thành công và database được tạo trên thiết bị.
3. Nhập dữ liệu theo UID, không trộn tài khoản.
4. So sánh chính xác tổng bản ghi và payload; số lượng đơn/khách/kho khớp.
5. Thử dữ liệu rỗng, dữ liệu lớn, JSON hỏng và lỗi giữa chừng; dữ liệu gốc và snapshot Room đã xác nhận không bị ghi đè khi nhập thất bại.
6. Có thể đọc lại snapshot Room và khớp checksum.

**Trạng thái hiện tại:** kiểm kê mã nguồn đã thực hiện; Room schema và bộ nhập theo lô đã được thêm vào nhánh. Chưa đánh dấu giai đoạn 1 hoàn tất cho đến khi workflow Android build xanh và kiểm thử nhập/đọc/đối chiếu thực tế trên thiết bị. Không được gọi đây là Room source-of-truth cho đến khi các màn hình được chuyển ở giai đoạn sau.


## Giai đoạn 2 — nền tảng Google/Firebase/Drive Native (đang triển khai)

### Những phần đã có trước giai đoạn này
- Android đăng nhập và khôi phục Firebase Authentication bằng plugin Native `@capacitor-firebase/authentication`.
- Android dùng Firebase Android config từ `android/app/google-services.json`; workflow kiểm tra đúng package `com.viluong.ai.business` và OAuth Web Client ID.
- Phạm vi Google OAuth đã yêu cầu gồm `drive.file`, `calendar.events`, email và profile. Không tự thu hẹp các scope đang dùng.

### Phần Native vừa bổ sung trên nhánh phát triển
- Thêm `NativeGoogleDrivePlugin`, đăng ký trực tiếp trong `MainActivity` trước khi Capacitor tạo Bridge.
- Access token Google Drive được mã hóa AES-GCM bằng khóa riêng trong Android Keystore; SharedPreferences chỉ giữ IV, ciphertext, thời điểm hết hạn và Firebase UID. Không ghi token thuần vào localStorage trong luồng Android mới.
- Khi khôi phục phiên Firebase, ứng dụng chỉ nhận lại token Native nếu UID khớp. Bản token cũ trong WebView chỉ được chuyển một lần khi profile lưu cũ có cùng UID; nếu bridge chưa sẵn sàng, giữ bản cũ để luồng tương thích không bị mất token.
- Các yêu cầu Drive Android qua Native `HttpURLConnection`, token được giải mã ở native layer và chỉ gửi tới HTTPS `www.googleapis.com` trên endpoint Drive v3 được allowlist. Web vẫn giữ transport fetch hiện tại.
- Tạo/cập nhật sự kiện Google Calendar trên Android cũng dùng cầu nối Native, endpoint Calendar v3 được allowlist riêng; Web giữ `fetch()` hiện tại. Scope `calendar.events` không bị thay đổi.
- Cài đặt có thẻ kiểm tra token Drive Native: chỉ hiển thị trạng thái còn hạn và thời điểm hết hạn, không lưu/hiển thị token trong UI.
- PATCH dùng `X-HTTP-Method-Override: PATCH` vì Android `HttpURLConnection` không hỗ trợ PATCH nhất quán; đây là fallback được Google Drive API hướng dẫn. 
- Giữ nguyên tên thư mục backup, tên file theo ngày, logic ghi đè cùng ngày, dọn backup cũ, cấu trúc JSON/CSV và logic khôi phục hiện có.
- Token vẫn có bản sao trong bộ nhớ phiên để các luồng tương thích và Google Calendar sử dụng trong cùng phiên; bản lưu lâu dài trên Android dùng Keystore.
- Mỗi request Native có giới hạn cầu nối 24 MB. Khi upload hoặc download vượt giới hạn, ứng dụng tự dùng lại transport WebView cũ thay vì từ chối file; các giao dịch backup cũ không bị xóa/ghi đè chỉ vì giới hạn cầu nối. Cần triển khai resumable/chunked Native transfer sau khi có số liệu kích thước backup thực tế.
- Token OAuth hết hạn phải đăng nhập/cấp quyền lại; chưa có refresh-token flow tự động trong plugin hiện có.

### Các phần còn lại của giai đoạn 2
1. Hoàn thiện luồng cấp quyền lại khi access token hết hạn, giữ Firebase identity và thông báo rõ khi Drive cần xác thực lại.
2. Bổ sung trạng thái Firebase session và phép thử request Drive/Calendar thành công gần nhất trong Cài đặt; tuyệt đối không hiển thị token.
3. Kiểm thử trên thiết bị: đăng nhập, mở lại app, đổi tài khoản, đăng xuất, tạo/liệt kê/tải lên/ghi đè/tải xuống/xóa backup, tạo/cập nhật lịch, token hết hạn, mất mạng và file lớn.
4. Kiểm tra backup/restore bao gồm các key đã bỏ sót ở phần kiểm kê giai đoạn 1; không đổi schema file cũ hoặc bỏ trường dữ liệu.
5. Kiểm tra cơ chế OAuth cấp quyền lại khi token hết hạn và luồng phục hồi legacy token nếu Keystore không khả dụng.

**Trạng thái:** nền tảng đăng nhập Firebase Native đã tồn tại; kho token an toàn và cầu nối Google Drive Native vừa được thêm vào nhánh. Chưa đánh dấu Giai đoạn 2 hoàn tất cho đến khi workflow Android xanh và các ca đăng nhập/Drive được kiểm thử trên thiết bị HONOR thật.
