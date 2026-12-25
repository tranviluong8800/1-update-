package com.viluong.ai.business;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.RemoteException;
import android.speech.RecognitionListener;
import android.speech.RecognitionService;
import android.speech.SpeechRecognizer;

/**
 * Lightweight RecognitionService declaration required by Android VoiceInteractionServiceInfo
 * so VĨ LƯƠNG Ai BUSINESS appears cleanly in Android / HONOR MagicOS Default Digital Assistant settings.
 *
 * Delegates through AudioCoordinator's single SpeechRecognizer resolved to an external system provider
 * (Google / OEM Speech Engine) so there is zero self-binding recursion and zero duplicate mic holders.
 */
public class ViLuongRecognitionService extends RecognitionService {

    @Override
    protected void onStartListening(Intent recognizerIntent, Callback listener) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            try {
                listener.error(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS);
            } catch (RemoteException ignored) {
            }
            return;
        }

        try {
            AudioCoordinator.getInstance(this).startSystemRecognitionBridge(
            recognizerIntent,
            new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    try {
                        listener.readyForSpeech(params);
                    } catch (RemoteException ignored) {
                    }
                }

                @Override
                public void onBeginningOfSpeech() {
                    try {
                        listener.beginningOfSpeech();
                    } catch (RemoteException ignored) {
                    }
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                    try {
                        listener.rmsChanged(rmsdB);
                    } catch (RemoteException ignored) {
                    }
                }

                @Override
                public void onBufferReceived(byte[] buffer) {
                    try {
                        listener.bufferReceived(buffer);
                    } catch (RemoteException ignored) {
                    }
                }

                @Override
                public void onEndOfSpeech() {
                    try {
                        listener.endOfSpeech();
                    } catch (RemoteException ignored) {
                    }
                }

                @Override
                public void onError(int error) {
                    try {
                        listener.error(error);
                    } catch (RemoteException ignored) {
                    }
                }

                @Override
                public void onResults(Bundle results) {
                    try {
                        listener.results(results);
                    } catch (RemoteException ignored) {
                    }
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    try {
                        listener.partialResults(partialResults);
                    } catch (RemoteException ignored) {
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {
                    // No-op
                }
            }
            );
        } catch (Throwable error) {
            android.util.Log.e("ViLuongRecognitionService", "Could not start the shared recognition session", error);
            try { listener.error(SpeechRecognizer.ERROR_CLIENT); } catch (RemoteException ignored) { }
        }
    }

    @Override
    protected void onCancel(Callback listener) {
        try {
            AudioCoordinator existing = AudioCoordinator.getExistingInstance();
            if (existing != null) existing.stopCommandRecognition();
        } catch (Throwable error) {
            android.util.Log.w("ViLuongRecognitionService", "Recognition cancel cleanup skipped", error);
        }
    }

    @Override
    protected void onStopListening(Callback listener) {
        try {
            AudioCoordinator existing = AudioCoordinator.getExistingInstance();
            if (existing != null) existing.stopSystemRecognitionListening();
        } catch (Throwable error) {
            android.util.Log.w("ViLuongRecognitionService", "Recognition stop-listening request skipped", error);
        }
    }
}
