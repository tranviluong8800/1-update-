package com.viluong.ai.business;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Native HTTPS transport for one configured API-key slot; the key never enters JavaScript. */
@CapacitorPlugin(name = "NativeAssistant")
public final class NativeAssistantPlugin extends Plugin {
    private static final ExecutorService IO_EXECUTOR = Executors.newFixedThreadPool(2, runnable -> {
        Thread thread = new Thread(runnable, "vl-native-ai-http");
        thread.setDaemon(true);
        return thread;
    });



    /** Deterministic navigation intent recognition runs in Native Android, not in the WebView. */
    @PluginMethod
    public void matchNavigationCommand(PluginCall call) {
        String command = call.getString("command", "");
        NativeAssistantNavigationCommands.Route route = NativeAssistantNavigationCommands.INSTANCE.match(command);
        JSObject result = new JSObject();
        if (route == null) {
            result.put("matched", false);
        } else {
            result.put("matched", true);
            result.put("destination", route.getDestination());
            result.put("spokenReply", route.getSpokenReply());
            String destination = route.getDestination();
            String tab = destination.startsWith("sales_") ? "sales" : destination;
            result.put("tab", tab);
        }
        call.resolve(result);
    }

    /** Classify supported deterministic voice commands in Native Android. */
    @PluginMethod
    public void matchLocalCommand(PluginCall call) {
        String command = call.getString("command", "");
        JSONObject result = NativeAssistantLocalCommandRouter.match(command == null ? "" : command);
        if (result == null) {
            JSObject unmatched = new JSObject();
            unmatched.put("matched", false);
            call.resolve(unmatched);
            return;
        }
        JSObject matched = new JSObject();
        matched.put("kind", result.optString("kind"));
        if (result.has("action")) matched.put("action", result.optString("action"));
        if (result.has("screen")) matched.put("screen", result.optString("screen"));
        if (result.has("label")) matched.put("label", result.optString("label"));
        if (result.has("appName")) matched.put("appName", result.optString("appName"));
        if (result.has("contactName")) matched.put("contactName", result.optString("contactName"));
        if (result.has("channel")) matched.put("channel", result.optString("channel"));
        if (result.has("messageText")) matched.put("messageText", result.optString("messageText"));
        if (result.has("stream")) matched.put("stream", result.optString("stream"));
        if (result.has("operation")) matched.put("operation", result.optString("operation"));
        if (result.has("value") && !result.isNull("value")) matched.put("value", result.optInt("value"));
        if (result.has("volumeValue") && !result.isNull("volumeValue")) matched.put("volumeValue", result.optInt("volumeValue"));
        matched.put("matched", true);
        call.resolve(matched);
    }

    /** Build bounded business context and assistant prompts in Native Android. */
    @PluginMethod
    public void buildAssistantTurnPrompt(PluginCall call) {
        try {
            JSONObject request = new JSONObject(call.getData().toString());
            JSONObject result = NativeAssistantTurnPromptBuilder.build(request);
            call.resolve(new JSObject(result.toString()));
        } catch (Throwable error) {
            call.reject(error.getMessage() == null
                ? "Không thể dựng ngữ cảnh Trợ lý AI Native."
                : error.getMessage());
        }
    }

    /**
     * Build assistant context from verified, UID-scoped encrypted Room data.
     * If the first migration snapshot is not verified, React keeps its existing
     * context path rather than treating an incomplete Room mirror as authoritative.
     */
    @PluginMethod
    public void buildAssistantTurnPromptFromRoom(PluginCall call) {
        String requestedUid = call.getString("uid", "").trim();
        String authenticatedUid = currentFirebaseUid();
        String message = call.getString("message", "");
        if (requestedUid.isEmpty() || authenticatedUid.isEmpty()
            || !authenticatedUid.equals(requestedUid)) {
            JSObject unavailable = new JSObject();
            unavailable.put("ready", false);
            call.resolve(unavailable);
            return;
        }
        NativeSalesRepository.sharedExecutor().execute(() -> {
            try {
                NativeBusinessDatabase db = NativeBusinessDatabase.getInstance(getContext().getApplicationContext());
                NativeMigrationDao dao = db.migrationDao();
                // Firebase identity can change while this request waits in the shared Room queue.
                if (!authenticatedUid.equals(currentFirebaseUid())) {
                    resolveRoomContextUnavailable(call);
                    return;
                }

                NativeMigrationStateEntity migration = dao.getMigrationState(requestedUid);
                NativeSalesRepository repository = new NativeSalesRepository(db);
                boolean verifiedMigration = migration != null
                    && migration.verified
                    && dao.countStaging(requestedUid) == 0;
                // The one-time Native login trampoline imports the three typed datasets
                // through NativeSalesRepository before the legacy snapshot marker exists.
                // Verify its encrypted vl_* mirrors against Room before using that path.
                boolean verifiedBusinessMirror = hasVerifiedRoomBusinessSnapshot(
                    requestedUid, dao, repository
                );
                if (!verifiedMigration && !verifiedBusinessMirror) {
                    resolveRoomContextUnavailable(call);
                    return;
                }
                java.text.SimpleDateFormat utcDate = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US);
                utcDate.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                String todayUtc = utcDate.format(new java.util.Date());

                double revenueToday = 0d;
                double totalDebt = 0d;
                for (JSONObject order : repository.orders(requestedUid)) {
                    String createdAt = order.optString("createdAt", "");
                    if (createdAt.length() >= 10 && todayUtc.equals(createdAt.substring(0, 10))) {
                        revenueToday += order.optDouble("totalPrice", 0d);
                    }
                    totalDebt += Math.max(0d, order.optDouble("remainingAmount", 0d));
                }

                double stockCount = 0d;
                for (JSONObject item : repository.inventory(requestedUid)) {
                    stockCount += item.optDouble("stock", 0d);
                }

                org.json.JSONArray customerRows = new org.json.JSONArray();
                for (JSONObject customer : repository.customers(requestedUid)) {
                    if (customerRows.length() >= 30) break;
                    customerRows.put(new JSONObject()
                        .put("name", customer.optString("name", ""))
                        .put("phone", customer.optString("phone", "")));
                }

                JSONObject request = new JSONObject()
                    .put("message", message)
                    .put("totalRevenueToday", revenueToday)
                    .put("totalDebt", totalDebt)
                    .put("stockCount", stockCount)
                    .put("customers", customerRows);
                JSONObject result = NativeAssistantTurnPromptBuilder.build(request);
                // Re-check after decrypting/building so a late account switch cannot
                // return one account's Room data into another account's assistant turn.
                if (!authenticatedUid.equals(currentFirebaseUid())) {
                    resolveRoomContextUnavailable(call);
                    return;
                }
                result.put("ready", true);
                call.resolve(new JSObject(result.toString()));
            } catch (Throwable error) {
                android.util.Log.w("NativeAssistant", "Room context unavailable (" + error.getClass().getSimpleName() + ").");
                resolveRoomContextUnavailable(call);
            }
        });
    }

    private void resolveRoomContextUnavailable(PluginCall call) {
        JSObject unavailable = new JSObject();
        unavailable.put("ready", false);
        call.resolve(unavailable);
    }

    /**
     * Verify the encrypted canonical vl_* snapshots still match the UID-scoped
     * Room rows. This also admits the first-login migration path, which restores
     * typed Room tables through NativeSalesRepository without a legacy state row.
     */
    private boolean hasVerifiedRoomBusinessSnapshot(
        String uid,
        NativeMigrationDao dao,
        NativeSalesRepository repository
    ) throws Exception {
        if (uid == null || uid.trim().isEmpty() || dao.countStaging(uid) != 0) return false;
        return matchesAssistantSnapshot(
                uid, "vl_orders",
                dao.getRecordByKey(uid, "vl_orders"),
                repository.orders(uid),
                new String[] {"createdAt"},
                new String[] {"totalPrice", "remainingAmount"}
            )
            && matchesAssistantSnapshot(
                uid, "vl_customers",
                dao.getRecordByKey(uid, "vl_customers"),
                repository.customers(uid),
                new String[] {"name", "phone"},
                new String[0]
            )
            && matchesAssistantSnapshot(
                uid, "vl_inventory",
                dao.getRecordByKey(uid, "vl_inventory"),
                repository.inventory(uid),
                new String[0],
                new String[] {"stock"}
            );
    }

    private boolean matchesAssistantSnapshot(
        String expectedUid,
        String expectedRecordKey,
        NativeRecordEntity snapshot,
        java.util.List<JSONObject> roomRows,
        String[] textFields,
        String[] numericFields
    ) throws Exception {
        if (snapshot == null
            || expectedUid == null || expectedUid.trim().isEmpty()
            || expectedRecordKey == null || expectedRecordKey.trim().isEmpty()
            || !expectedUid.equals(snapshot.uid)
            || !expectedRecordKey.equals(snapshot.recordKey)) return false;
        String raw;
        if (snapshot.payloadIv != null && !snapshot.payloadIv.isEmpty()) {
            if (snapshot.payloadCiphertext == null || snapshot.payloadCiphertext.isEmpty()) return false;
            raw = NativePayloadCipher.decrypt(snapshot.payloadIv, snapshot.payloadCiphertext);
        } else {
            raw = snapshot.payloadJson;
        }
        if (raw == null || raw.trim().isEmpty()) return false;
        org.json.JSONArray source = new org.json.JSONArray(raw);
        if (source.length() != roomRows.size()) return false;

        java.util.Map<String, JSONObject> sourceById = new java.util.HashMap<>();
        for (int index = 0; index < source.length(); index++) {
            JSONObject item = source.optJSONObject(index);
            if (item == null) return false;
            String id = item.optString("id", "").trim();
            if (id.isEmpty() || sourceById.put(id, item) != null) return false;
        }

        java.util.Set<String> matchedIds = new java.util.HashSet<>();
        for (JSONObject roomRow : roomRows) {
            String id = roomRow.optString("id", "").trim();
            JSONObject sourceRow = sourceById.get(id);
            if (id.isEmpty() || sourceRow == null || !matchedIds.add(id)) return false;
            for (String field : textFields) {
                if (!sourceRow.optString(field, "").equals(roomRow.optString(field, ""))) return false;
            }
            for (String field : numericFields) {
                boolean sourceHasValue = sourceRow.has(field) && !sourceRow.isNull(field);
                boolean roomHasValue = roomRow.has(field) && !roomRow.isNull(field);
                if (sourceHasValue != roomHasValue) return false;
                if (sourceHasValue) {
                    double sourceValue = sourceRow.optDouble(field, Double.NaN);
                    double roomValue = roomRow.optDouble(field, Double.NaN);
                    if (!Double.isFinite(sourceValue) || !Double.isFinite(roomValue)
                        || Double.compare(sourceValue, roomValue) != 0) return false;
                }
            }
        }
        return matchedIds.size() == sourceById.size();
    }

    /** Match caller-supplied UID to the native Firebase Authentication session. */
    private String currentFirebaseUid() {
        try {
            Class<?> authClass = Class.forName("com.google.firebase.auth.FirebaseAuth");
            Object auth = authClass.getMethod("getInstance").invoke(null);
            Object user = authClass.getMethod("getCurrentUser").invoke(auth);
            Object value = user == null ? null : user.getClass().getMethod("getUid").invoke(user);
            return value instanceof String ? ((String) value).trim() : "";
        } catch (Throwable ignored) {
            return "";
        }
    }

    /** Parse and normalize model action JSON in Native Android before it reaches React. */
    @PluginMethod
    public void parseAssistantResponse(PluginCall call) {
        String raw = call.getString("raw", "");
        try {
            JSONObject parsed = NativeAssistantResponseParser.parse(raw);
            call.resolve(new JSObject(parsed.toString()));
        } catch (Throwable error) {
            JSObject fallback = new JSObject();
            fallback.put("reply", raw == null ? "" : raw.substring(0, Math.min(raw.length(), 4000)));
            JSObject action = new JSObject();
            action.put("type", "chat");
            fallback.put("action", action);
            fallback.put("parsed", false);
            call.resolve(fallback);
        }
    }

    /** Build the existing order extraction prompt in Native Android. */
    @PluginMethod
    public void buildOrderExtractionPrompt(PluginCall call) {
        try {
            JSONObject request = new JSONObject(call.getData().toString());
            JSONObject result = NativeAssistantOrderPromptBuilder.build(request);
            call.resolve(new JSObject(result.toString()));
        } catch (Throwable error) {
            call.reject(error.getMessage() == null
                ? "Không thể dựng yêu cầu trích xuất đơn hàng Native."
                : error.getMessage());
        }
    }

    /** Parse AI order extraction JSON in Native Android before React creates the draft. */
    @PluginMethod
    public void parseOrderExtraction(PluginCall call) {
        String raw = call.getString("raw", "");
        JSObject result = new JSObject();
        try {
            JSONObject order = NativeAssistantOrderParser.parse(raw == null ? "" : raw);
            result.put("parsed", true);
            result.put("order", new JSObject(order.toString()));
        } catch (Throwable error) {
            result.put("parsed", false);
            result.put("error", error.getMessage() == null ? "Dữ liệu đơn hàng AI không hợp lệ." : error.getMessage());
        }
        call.resolve(result);
    }

    @PluginMethod
    public void executeGeminiFallback(PluginCall call) {
        final JSONObject request;
        try {
            request = new JSONObject(call.getData().toString());
        } catch (Exception error) {
            call.reject("Yêu cầu Gemini dự phòng không đúng định dạng.");
            return;
        }
        if (request.optString("systemPrompt").trim().isEmpty()
            || request.optString("userPrompt").trim().isEmpty()) {
            call.reject("Thiếu system prompt hoặc nội dung Gemini dự phòng.");
            return;
        }
        IO_EXECUTOR.execute(() -> {
            try {
                JSONObject result = NativeAssistantEngine.completeGeminiServiceFallback(getContext(), request);
                call.resolve(new JSObject(result.toString()));
            } catch (Throwable error) {
                JSObject result = new JSObject();
                result.put("ok", false);
                result.put("statusCode", 0);
                result.put("errorCode", "NATIVE_AI_ERROR");
                result.put("message", error.getMessage() == null
                    ? "Không thể gọi Gemini dự phòng bằng Native Android."
                    : error.getMessage());
                call.resolve(result);
            }
        });
    }

    @PluginMethod
    public void executeProvider(PluginCall call) {
        final JSONObject request;
        try {
            request = new JSONObject(call.getData().toString());
        } catch (Exception error) {
            call.reject("Yêu cầu AI Native không đúng định dạng.");
            return;
        }

        if (request.optString("slotId").trim().isEmpty()
            || request.optString("systemPrompt").trim().isEmpty()
            || request.optString("userPrompt").trim().isEmpty()) {
            call.reject("Thiếu ID khe API Key hoặc nội dung yêu cầu AI.");
            return;
        }

        IO_EXECUTOR.execute(() -> {
            try {
                JSONObject result = NativeAssistantEngine.completeConfiguredSlot(getContext(), request);
                call.resolve(new JSObject(result.toString()));
            } catch (Throwable error) {
                JSObject result = new JSObject();
                result.put("ok", false);
                result.put("statusCode", 0);
                result.put("errorCode", "NATIVE_AI_ERROR");
                result.put("message", error.getMessage() == null
                    ? "Không thể gọi AI bằng Native Android."
                    : error.getMessage());
                call.resolve(result);
            }
        });
    }
}
