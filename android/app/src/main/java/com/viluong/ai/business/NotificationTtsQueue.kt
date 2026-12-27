package com.viluong.ai.business

import android.content.Context

/**
 * Notification Reader facade over AudioCoordinator's single native TextToSpeech engine.
 *
 * Notification speech keeps its own queue/channel and can be stopped independently,
 * but it never creates a second TextToSpeech instance or competes for audio focus.
 * Assistant speech has priority in AudioCoordinator; notification speech never enters
 * Assistant Work, order detection, History prompts, or React callbacks.
 */
object NotificationTtsQueue {

    @JvmStatic
    fun enqueue(context: Context, text: String) {
        enqueue(context, text, false)
    }

    @JvmStatic
    fun enqueue(context: Context, text: String, interruptReplayBatch: Boolean) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        AudioCoordinator.getInstance(context.applicationContext)
            .enqueueNotificationSpeech(clean, interruptReplayBatch)
    }

    /** Clears only notification speech; assistant speech and its queue are preserved. */
    @JvmStatic
    fun stop(context: Context?) {
        AudioCoordinator.getExistingInstance()?.stopNotificationTtsOnly()
    }

    /**
     * NotificationReaderService may be destroyed while Assistant Work is active.
     * Do not shut down the shared engine; only invalidate the notification channel.
     */
    @JvmStatic
    fun shutdown() {
        AudioCoordinator.getExistingInstance()?.stopNotificationTtsOnly()
    }

    @JvmStatic
    fun getQueueSize(): Int =
        AudioCoordinator.getExistingInstance()?.notificationQueueSize ?: 0

    @JvmStatic
    fun isSpeaking(): Boolean =
        AudioCoordinator.getExistingInstance()?.isNotificationTtsSpeaking() ?: false
}
