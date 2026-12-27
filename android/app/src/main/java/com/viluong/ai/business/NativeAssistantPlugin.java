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
