package com.viluong.ai.business;

import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.io.ByteArrayOutputStream;

/**
 * Transparent PCM tap for speech recognition. It forwards the original decoded
 * audio unchanged to Media3 while asynchronously copying a 16 kHz mono stream
 * to the translation pipeline. It never opens the microphone.
 */
final class NativeVideoPcmTapAudioProcessor implements AudioProcessor {
    interface Listener {
        void onPcm16Mono(byte[] pcm16);
    }

    private final Listener listener;
    private AudioFormat inputFormat = AudioFormat.NOT_SET;
    private ByteBuffer outputBuffer = EMPTY_BUFFER;
    private boolean inputEnded;
    private volatile boolean captureEnabled = false;
    private long resamplePhase;
    private long sampleAccumulator;
    private int samplesInAccumulator;
    private final ByteArrayOutputStream speechChunk = new ByteArrayOutputStream(8192);

    NativeVideoPcmTapAudioProcessor(Listener listener) {
        this.listener = listener;
    }

    void setCaptureEnabled(boolean enabled) {
        captureEnabled = enabled;
    }

    @Override
    public AudioFormat configure(AudioFormat format) throws UnhandledAudioFormatException {
        inputFormat = format;
        resamplePhase = 0L;
        sampleAccumulator = 0L;
        samplesInAccumulator = 0;
        speechChunk.reset();
        return format;
    }

    @Override
    public boolean isActive() {
        return inputFormat != AudioFormat.NOT_SET
            && (inputFormat.encoding == C.ENCODING_PCM_16BIT
                || inputFormat.encoding == C.ENCODING_PCM_FLOAT);
    }

    @Override
    public void queueInput(ByteBuffer inputBuffer) {
        if (!inputBuffer.hasRemaining()) return;
        ByteBuffer source = inputBuffer.duplicate().order(ByteOrder.LITTLE_ENDIAN);
        int sourceStart = source.position();
        ByteBuffer passthrough = ByteBuffer.allocateDirect(inputBuffer.remaining());
        passthrough.put(source.duplicate());
        passthrough.flip();
        inputBuffer.position(inputBuffer.limit());
        this.outputBuffer = passthrough;

        if (!captureEnabled) {
            speechChunk.reset();
            return;
        }
        if (!isActive() || listener == null) return;
        int bytesPerSample = inputFormat.encoding == C.ENCODING_PCM_FLOAT ? 4 : 2;
        int frameBytes = bytesPerSample * inputFormat.channelCount;
        int frames = source.remaining() / frameBytes;
        ByteArrayOutputStream converted = new ByteArrayOutputStream(Math.max(512, frames / 2));
        for (int frame = 0; frame < frames; frame++) {
            long mono = 0L;
            int frameOffset = sourceStart + frame * frameBytes;
            for (int channel = 0; channel < inputFormat.channelCount; channel++) {
                int sampleOffset = frameOffset + channel * bytesPerSample;
                int sample;
                if (inputFormat.encoding == C.ENCODING_PCM_FLOAT) {
                    float value = source.getFloat(sampleOffset);
                    sample = Math.round(Math.max(-1f, Math.min(1f, value)) * 32767f);
                } else {
                    sample = source.getShort(sampleOffset);
                }
                mono += sample;
            }
            int monoSample = (int) (mono / Math.max(1, inputFormat.channelCount));
            sampleAccumulator += monoSample;
            samplesInAccumulator++;
            resamplePhase += 16000L;
            if (resamplePhase >= inputFormat.sampleRate) {
                resamplePhase -= inputFormat.sampleRate;
                int resampled = samplesInAccumulator == 0 ? monoSample
                    : (int) (sampleAccumulator / samplesInAccumulator);
                converted.write(resampled & 0xff);
                converted.write((resampled >> 8) & 0xff);
                sampleAccumulator = 0L;
                samplesInAccumulator = 0;
            }
        }
        byte[] pcm = converted.toByteArray();
        if (pcm.length > 0) {
            speechChunk.write(pcm, 0, pcm.length);
            if (speechChunk.size() >= 8192) {
                byte[] ready = speechChunk.toByteArray();
                speechChunk.reset();
                listener.onPcm16Mono(ready);
            }
        }
    }

    @Override
    public void queueEndOfStream() {
        inputEnded = true;
        if (captureEnabled && speechChunk.size() > 0 && listener != null) {
            byte[] ready = speechChunk.toByteArray();
            speechChunk.reset();
            listener.onPcm16Mono(ready);
        } else {
            speechChunk.reset();
        }
    }

    @Override
    public ByteBuffer getOutput() {
        ByteBuffer output = outputBuffer;
        outputBuffer = EMPTY_BUFFER;
        return output;
    }

    @Override
    public boolean isEnded() {
        return inputEnded && outputBuffer == EMPTY_BUFFER;
    }

    @Override
    public void flush() {
        outputBuffer = EMPTY_BUFFER;
        inputEnded = false;
        resamplePhase = 0L;
        sampleAccumulator = 0L;
        samplesInAccumulator = 0;
        speechChunk.reset();
    }

    @Override
    public void reset() {
        flush();
        inputFormat = AudioFormat.NOT_SET;
    }
}
