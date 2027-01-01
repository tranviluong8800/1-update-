package com.viluong.ai.business;

import android.content.ClipData;
import android.content.ComponentName;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.media.MediaCodec;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.net.Uri;
import android.os.Environment;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.view.Surface;
import android.view.View;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.TextureView;
import android.widget.FrameLayout;

import androidx.media3.common.MediaItem;
import androidx.media3.ui.PlayerView;
import androidx.test.core.app.ActivityScenario;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/**
 * Runs the real MediaSessionService/ExoPlayer on an Android emulator.
 * The emulator's built-in AVC encoder creates a deterministic local MP4
 * fixture, so CI does not need apt, FFmpeg downloads, or external media URLs.
 */
@RunWith(AndroidJUnit4.class)
public final class NativeMedia3PlaybackInstrumentedTest {
    private Context context;
    private LocalMediaServer server;
    private byte[] mp4Fixture;
    private Uri insertedVideoUri;
    private ListenableFuture<MediaController> controllerFuture;
    private MediaController controller;

    @Before
    public void setUp() throws Exception {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        mp4Fixture = createMp4Fixture(context, 160);
        assertTrue("Generated MP4 fixture must not be empty", mp4Fixture.length > 4096);
        server = new LocalMediaServer(mp4Fixture);
        server.start();

        SessionToken token = new SessionToken(
            context,
            new ComponentName(context, NativeMusicPlaybackService.class)
        );
        controllerFuture = new MediaController.Builder(context, token).buildAsync();
        controller = controllerFuture.get(20, TimeUnit.SECONDS);
        assertNotNull("Media3 MediaController must connect to the real app service", controller);
    }

    @After
    public void tearDown() throws Exception {
        if (context != null) {
            try {
                Intent stop = new Intent(context, NativeMusicPlaybackService.class);
                stop.putExtra("control", "stop");
                context.startService(stop);
                context.stopService(new Intent(context, NativeMusicPlaybackService.class));
            } catch (Throwable ignored) {}
        }
        if (controller != null) {
            try { controller.release(); } catch (Throwable ignored) {}
        }
        if (controllerFuture != null) {
            try { MediaController.releaseFuture(controllerFuture); } catch (Throwable ignored) {}
        }
        if (server != null) server.close();
        if (insertedVideoUri != null) {
            try { context.getContentResolver().delete(insertedVideoUri, null, null); }
            catch (Throwable ignored) {}
            insertedVideoUri = null;
        }
    }

    @Test
    public void contentUriFromPhoneStorageIsStagedAndPlayedByMedia3() throws Exception {
        insertedVideoUri = createMediaStoreVideo(mp4Fixture);
        assertNotNull("MediaStore must return a content:// URI for the local video", insertedVideoUri);
        assertEquals("content", insertedVideoUri.getScheme());

        // Simulate Gallery/Files providers that send a generic MIME instead of video/mp4.
        Intent openWith = new Intent(context, NativeVideoPlayerActivity.class);
        openWith.setAction(Intent.ACTION_VIEW);
        openWith.setDataAndType(insertedVideoUri, "application/octet-stream");
        openWith.setClipData(ClipData.newRawUri("vl-local-uri-test.mp4", insertedVideoUri));
        openWith.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        try (ActivityScenario<NativeVideoPlayerActivity> scenario =
                 ActivityScenario.launch(openWith)) {
            awaitPlaying(null, 30_000L);
            MediaItem current = controller.getCurrentMediaItem();
            assertNotNull("Media3 must install a direct video item for the content URI", current);
            assertNotNull("Media3 video item must have a local configuration", current.localConfiguration);
            Uri playbackUri = current.localConfiguration.uri;
            assertEquals("file", playbackUri.getScheme());
            assertTrue("Content URI must be staged inside the app's incoming-videos cache",
                playbackUri.getPath().contains("incoming-videos"));
            File stagedFile = new File(playbackUri.getPath());
            assertTrue("Staged local video must exist and contain the complete MP4",
                stagedFile.isFile() && stagedFile.length() >= mp4Fixture.length);
            assertTrue("Media3 must resolve a non-zero local video duration",
                controller.getDuration() > 0L);
            assertEquals(Player.STATE_READY, controller.getPlaybackState());
            assertTrue("Media3 must actually play the staged local video", controller.isPlaying());
        }
    }

    private Uri createMediaStoreVideo(byte[] bytes) throws Exception {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Video.Media.DISPLAY_NAME, "vl-local-uri-test.mp4");
        values.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
        values.put(MediaStore.Video.Media.RELATIVE_PATH,
            Environment.DIRECTORY_MOVIES + "/ViLuongBusinessTest");
        values.put(MediaStore.Video.Media.IS_PENDING, 1);
        Uri uri = context.getContentResolver().insert(
            MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values);
        assertNotNull("Could not insert test video into MediaStore", uri);
        try (OutputStream output = context.getContentResolver().openOutputStream(uri, "w")) {
            assertNotNull("Could not open MediaStore output stream", output);
            output.write(bytes);
            output.flush();
        }
        ContentValues ready = new ContentValues();
        ready.put(MediaStore.Video.Media.IS_PENDING, 0);
        context.getContentResolver().update(uri, ready, null, null);
        return uri;
    }

    @Test
    public void actualMedia3ServicePlaysMusicAndDirectVideo() throws Exception {
        String mediaUrl = server.url();
        JSONObject track = new JSONObject();
        track.put("id", "emulator-media3-music");
        track.put("title", "Media3 Emulator Music Test");
        track.put("artist", "Vĩ Lương Test");
        track.put("fullTrackAudioUrl", mediaUrl);
        track.put("durationSec", 120);
        JSONArray queue = new JSONArray().put(track);

        Intent music = new Intent(context, NativeMusicPlaybackService.class);
        music.setAction("vl.music.START");
        music.putExtra("tracksJson", queue.toString());
        music.putExtra("startIndex", 0);
        music.putExtra("volume", 80f);
        context.startForegroundService(music);

        awaitPlaying("emulator-media3-music", 20_000L);
        long firstPosition = controller.getCurrentPosition();
        Thread.sleep(700L);
        assertTrue("Media3 playback position must advance", controller.getCurrentPosition() > firstPosition);

        controller.pause();
        awaitPaused(5_000L);
        controller.play();
        awaitPlaying("emulator-media3-music", 5_000L);

        Intent video = new Intent(context, NativeMusicPlaybackService.class);
        video.setAction("vl.media.START_VIDEO");
        video.putExtra("url", mediaUrl);
        video.putExtra("title", "Media3 Emulator Video Test");
        video.putExtra("artist", "Vĩ Lương Test");
        video.putExtra("mimeType", "video/mp4");
        context.startForegroundService(video);

        awaitPlaying(null, 20_000L);
        MediaItem current = controller.getCurrentMediaItem();
        assertNotNull("Direct video must install a Media3 item", current);
        assertTrue("Direct video must replace the music queue",
            current.mediaId.startsWith("direct-video-"));
        assertEquals("Media3 Emulator Video Test",
            String.valueOf(controller.getMediaMetadata().title));
        assertTrue("Direct video must use the same live Media3 session",
            controller.getPlaybackState() == Player.STATE_READY && controller.isPlaying());
    }

    @Test
    public void media3TextureViewRendersRealFramesAfterMiniFullscreenAndRotation() throws Exception {
        String mediaUrl = server.url();
        Intent video = new Intent(context, NativeMusicPlaybackService.class);
        video.setAction("vl.media.START_VIDEO");
        video.putExtra("url", mediaUrl);
        video.putExtra("title", "Media3 Surface Pixel Test");
        video.putExtra("artist", "Vĩ Lương Test");
        video.putExtra("mimeType", "video/mp4");
        context.startForegroundService(video);
        awaitPlaying(null, 20_000L);

        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            AtomicReference<PlayerView> playerViewRef = new AtomicReference<>();
            AtomicReference<TextureView> textureViewRef = new AtomicReference<>();
            scenario.onActivity(activity -> {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                FrameLayout root = activity.findViewById(android.R.id.content);
                PlayerView playerView = (PlayerView) LayoutInflater.from(activity)
                    .inflate(R.layout.vl_native_media3_surface, root, false);
                playerView.setUseController(false);
                FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                    dp(activity, 320), dp(activity, 180), Gravity.CENTER);
                root.addView(playerView, params);
                playerView.setPlayer(controller);
                playerView.bringToFront();
                View surface = playerView.getVideoSurfaceView();
                assertTrue("Production Media3 layout must use a TextureView surface",
                    surface instanceof TextureView);
                playerViewRef.set(playerView);
                textureViewRef.set((TextureView) surface);
            });
            awaitActivityOrientation(scenario, Configuration.ORIENTATION_PORTRAIT, 8_000L);
            assertTextureFrameVisible(scenario, textureViewRef, "normal");

            // Mini/popup size: keep the exact same Media3 output attached while the
            // host is resized to a compact floating-player rectangle.
            scenario.onActivity(activity -> {
                PlayerView playerView = playerViewRef.get();
                FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                    dp(activity, 176), dp(activity, 99),
                    Gravity.BOTTOM | Gravity.RIGHT);
                params.rightMargin = dp(activity, 12);
                params.bottomMargin = dp(activity, 24);
                playerView.setLayoutParams(params);
            });
            assertTextureFrameVisible(scenario, textureViewRef, "mini");

            // Fullscreen landscape: use the production MainActivity window/orientation path.
            scenario.onActivity(activity -> {
                activity.setImmersiveVideoMode(true, ignored -> {});
                activity.setVideoOrientationMode("landscape", ignored -> {});
                playerViewRef.get().setLayoutParams(new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT));
            });
            awaitActivityOrientation(scenario, Configuration.ORIENTATION_LANDSCAPE, 8_000L);
            assertTextureFrameVisible(scenario, textureViewRef, "landscape-fullscreen");

            // Restore normal portrait viewport after leaving immersive mode.
            scenario.onActivity(activity -> {
                activity.setImmersiveVideoMode(false, ignored -> {});
                activity.setVideoOrientationMode("auto", ignored -> {});
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                playerViewRef.get().setLayoutParams(new FrameLayout.LayoutParams(
                    dp(activity, 320), dp(activity, 180), Gravity.CENTER));
            });
            awaitActivityOrientation(scenario, Configuration.ORIENTATION_PORTRAIT, 8_000L);
            assertTextureFrameVisible(scenario, textureViewRef, "portrait-restored");

            scenario.onActivity(activity -> {
                PlayerView playerView = playerViewRef.get();
                playerView.setPlayer(null);
                ((FrameLayout) activity.findViewById(android.R.id.content)).removeView(playerView);
            });
        }
    }

    private static int dp(MainActivity activity, int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }

    private static void awaitActivityOrientation(
            ActivityScenario<MainActivity> scenario, int expected, long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        AtomicReference<Integer> observed = new AtomicReference<>(-1);
        while (SystemClock.elapsedRealtime() < deadline) {
            scenario.onActivity(activity ->
                observed.set(activity.getResources().getConfiguration().orientation));
            if (observed.get() == expected) return;
            Thread.sleep(100L);
        }
        throw new AssertionError("Expected orientation " + expected + " but observed " + observed.get());
    }

    private static void assertTextureFrameVisible(
            ActivityScenario<MainActivity> scenario, AtomicReference<TextureView> textureRef,
            String phase) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 3_500L;
        int lastBrightPixels = 0;
        String lastSize = "unavailable";
        while (SystemClock.elapsedRealtime() < deadline) {
            AtomicReference<Integer> brightPixels = new AtomicReference<>(0);
            AtomicReference<String> size = new AtomicReference<>("unavailable");
            scenario.onActivity(activity -> {
                TextureView texture = textureRef.get();
                if (texture == null || !texture.isAvailable()
                        || texture.getWidth() < 2 || texture.getHeight() < 2) return;
                size.set(texture.getWidth() + "x" + texture.getHeight());
                Bitmap bitmap = null;
                try {
                    bitmap = texture.getBitmap();
                    if (bitmap == null) return;
                    int step = Math.max(1, Math.min(bitmap.getWidth(), bitmap.getHeight()) / 70);
                    int count = 0;
                    for (int y = 0; y < bitmap.getHeight(); y += step) {
                        for (int x = 0; x < bitmap.getWidth(); x += step) {
                            int pixel = bitmap.getPixel(x, y);
                            if (android.graphics.Color.red(pixel) > 205
                                    && android.graphics.Color.green(pixel) > 205
                                    && android.graphics.Color.blue(pixel) > 205) {
                                count++;
                            }
                        }
                    }
                    brightPixels.set(count);
                } catch (Throwable ignored) {
                } finally {
                    if (bitmap != null && !bitmap.isRecycled()) bitmap.recycle();
                }
            });
            lastBrightPixels = brightPixels.get();
            lastSize = size.get();
            // The encoded test fixture contains a moving white rectangle over a dark
            // background. Bright pixels prove that decoded video frames reached TextureView,
            // not merely that MediaSession reports READY+PLAYING.
            if (lastBrightPixels >= 8) return;
            Thread.sleep(100L);
        }
        throw new AssertionError("No decoded video pixels reached TextureView during " + phase
            + "; surface=" + lastSize + "; brightSamples=" + lastBrightPixels);
    }

    private void awaitPlaying(String expectedMediaId, long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        String lastState = "";
        while (SystemClock.elapsedRealtime() < deadline) {
            MediaItem item = controller.getCurrentMediaItem();
            boolean idMatches = expectedMediaId == null
                ? item != null && item.mediaId.startsWith("direct-video-")
                : item != null && expectedMediaId.equals(item.mediaId);
            lastState = "state=" + controller.getPlaybackState()
                + ", isPlaying=" + controller.isPlaying()
                + ", item=" + (item == null ? "null" : item.mediaId)
                + ", error=" + controller.getPlayerError();
            if (idMatches && controller.getPlaybackState() == Player.STATE_READY
                    && controller.isPlaying()) return;
            if (controller.getPlayerError() != null) break;
            Thread.sleep(100L);
        }
        throw new AssertionError("Media3 did not enter READY+PLAYING: " + lastState);
    }

    private void awaitPaused(long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (!controller.isPlaying() && !controller.getPlayWhenReady()) return;
            Thread.sleep(50L);
        }
        throw new AssertionError("Media3 did not pause through the MediaSession controller.");
    }

    private static byte[] createMp4Fixture(Context context, int frameCount) throws Exception {
        File output = new File(context.getCacheDir(), "media3-emulator-fixture.mp4");
        if (output.exists() && !output.delete()) {
            throw new IllegalStateException("Cannot replace stale Media3 fixture: " + output);
        }

        MediaCodec encoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
        MediaMuxer muxer = new MediaMuxer(
            output.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        Surface inputSurface = null;
        boolean encoderStarted = false;
        EncoderOutput outputState = new EncoderOutput();
        try {
            MediaFormat format = MediaFormat.createVideoFormat(
                MediaFormat.MIMETYPE_VIDEO_AVC, 320, 240);
            format.setInteger(MediaFormat.KEY_COLOR_FORMAT,
                android.media.MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
            format.setInteger(MediaFormat.KEY_BIT_RATE, 180_000);
            format.setInteger(MediaFormat.KEY_FRAME_RATE, 10);
            format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);

            encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            inputSurface = encoder.createInputSurface();
            encoder.start();
            encoderStarted = true;

            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            for (int frame = 0; frame < frameCount; frame++) {
                Canvas canvas = inputSurface.lockCanvas(null);
                try {
                    canvas.drawColor((frame / 5) % 2 == 0 ? Color.BLACK : Color.DKGRAY);
                    paint.setColor(Color.WHITE);
                    float left = 12 + (frame % 20) * 8;
                    canvas.drawRect(left, 40, left + 48, 100, paint);
                } finally {
                    inputSurface.unlockCanvasAndPost(canvas);
                }
                drainEncoder(encoder, muxer, outputState, false);
                Thread.sleep(100L);
            }

            encoder.signalEndOfInputStream();
            drainEncoder(encoder, muxer, outputState, true);
            if (!outputState.muxerStarted || !output.exists() || output.length() <= 4096) {
                throw new IllegalStateException("Emulator AVC encoder did not produce a valid MP4 fixture.");
            }
        } finally {
            if (encoderStarted) {
                try { encoder.stop(); } catch (Exception ignored) {}
            }
            try { encoder.release(); } catch (Exception ignored) {}
            if (inputSurface != null) {
                try { inputSurface.release(); } catch (Exception ignored) {}
            }
            if (outputState.muxerStarted) {
                try { muxer.stop(); } catch (Exception ignored) {}
            }
            try { muxer.release(); } catch (Exception ignored) {}
        }

        try (InputStream input = new FileInputStream(output);
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
            return bytes.toByteArray();
        }
    }

    private static void drainEncoder(
            MediaCodec encoder, MediaMuxer muxer, EncoderOutput state,
            boolean waitForEndOfStream) throws Exception {
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        long deadline = SystemClock.elapsedRealtime() + 20_000L;
        boolean endOfStream = false;
        do {
            int index = encoder.dequeueOutputBuffer(info, waitForEndOfStream ? 10_000L : 0L);
            if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
                if (!waitForEndOfStream) return;
                if (SystemClock.elapsedRealtime() >= deadline) {
                    throw new IllegalStateException("Timed out draining emulator AVC encoder.");
                }
                continue;
            }
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                if (state.muxerStarted) {
                    throw new IllegalStateException("AVC encoder changed output format twice.");
                }
                state.trackIndex = muxer.addTrack(encoder.getOutputFormat());
                muxer.start();
                state.muxerStarted = true;
                continue;
            }
            if (index >= 0) {
                ByteBuffer encoded = encoder.getOutputBuffer(index);
                if (encoded != null && info.size > 0
                        && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                    if (!state.muxerStarted) {
                        encoder.releaseOutputBuffer(index, false);
                        throw new IllegalStateException("AVC sample arrived before MP4 muxer start.");
                    }
                    encoded.position(info.offset);
                    encoded.limit(info.offset + info.size);
                    muxer.writeSampleData(state.trackIndex, encoded, info);
                }
                endOfStream = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                encoder.releaseOutputBuffer(index, false);
            }
        } while (waitForEndOfStream && !endOfStream);
    }

    private static final class EncoderOutput {
        int trackIndex = -1;
        boolean muxerStarted;
    }

    private static final class LocalMediaServer implements Closeable {
        private final byte[] body;
        private ServerSocket socket;
        private Thread acceptThread;
        private volatile boolean closed;

        LocalMediaServer(byte[] body) { this.body = body; }

        void start() throws Exception {
            socket = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"));
            acceptThread = new Thread(() -> {
                while (!closed) {
                    try {
                        Socket client = socket.accept();
                        Thread worker = new Thread(() -> serve(client), "vl-media3-http-worker");
                        worker.setDaemon(true);
                        worker.start();
                    } catch (Exception error) {
                        if (!closed) android.util.Log.e("VLMedia3Test", "HTTP accept failed", error);
                    }
                }
            }, "vl-media3-http-accept");
            acceptThread.setDaemon(true);
            acceptThread.start();
        }

        String url() { return "http://127.0.0.1:" + socket.getLocalPort() + "/media3-smoke.mp4"; }

        private void serve(Socket client) {
            try (Socket connection = client) {
                connection.setSoTimeout(5000);
                BufferedReader reader = new BufferedReader(new InputStreamReader(
                    connection.getInputStream(), StandardCharsets.US_ASCII));
                String line;
                String range = null;
                boolean head = false;
                while ((line = reader.readLine()) != null && !line.isEmpty()) {
                    if (line.startsWith("HEAD ")) head = true;
                    if (line.regionMatches(true, 0, "Range:", 0, 6)) range = line.substring(6).trim();
                }

                int start = 0;
                int end = body.length - 1;
                int status = 200;
                if (range != null && range.startsWith("bytes=")) {
                    String value = range.substring(6).split(",", 2)[0];
                    String[] bounds = value.split("-", 2);
                    start = Integer.parseInt(bounds[0]);
                    if (bounds.length > 1 && !bounds[1].isEmpty()) {
                        end = Math.min(end, Integer.parseInt(bounds[1]));
                    }
                    if (start < 0 || start >= body.length || end < start) {
                        OutputStream out = connection.getOutputStream();
                        out.write("HTTP/1.1 416 Range Not Satisfiable\r\nConnection: close\r\n\r\n"
                            .getBytes(StandardCharsets.US_ASCII));
                        out.flush();
                        return;
                    }
                    status = 206;
                }
                int length = end - start + 1;
                OutputStream out = connection.getOutputStream();
                String headers = "HTTP/1.1 " + status
                    + (status == 206 ? " Partial Content\r\n" : " OK\r\n")
                    + "Content-Type: video/mp4\r\n"
                    + "Accept-Ranges: bytes\r\n"
                    + "Content-Length: " + length + "\r\n"
                    + (status == 206 ? "Content-Range: bytes " + start + "-" + end
                        + "/" + body.length + "\r\n" : "")
                    + "Connection: close\r\n\r\n";
                out.write(headers.getBytes(StandardCharsets.US_ASCII));
                if (!head) out.write(body, start, length);
                out.flush();
            } catch (Exception error) {
                if (!closed) android.util.Log.e("VLMedia3Test", "HTTP response failed", error);
            }
        }

        @Override public void close() {
            closed = true;
            try { if (socket != null) socket.close(); } catch (Exception ignored) {}
            if (acceptThread != null) acceptThread.interrupt();
        }
    }
}
