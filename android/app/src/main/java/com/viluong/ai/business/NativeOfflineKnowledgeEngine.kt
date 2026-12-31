package com.viluong.ai.business

import android.content.Context
import org.json.JSONObject

/**
 * Reads existing user-installed Capacitor offline packs without changing storage.
 * React continues to own pack download/install/update; Native owns query matching.
 */
internal object NativeOfflineKnowledgeEngine {
    private const val PREFERENCES_GROUP = "CapacitorStorage"
    private const val STORAGE_PREFIX = "vl_offline_knowledge_pack_v1_"

    fun answer(context: Context, rawQuery: String): String? {
        if (rawQuery.isBlank()) return null
        return try {
            val preferences = context.applicationContext.getSharedPreferences(
                PREFERENCES_GROUP,
                Context.MODE_PRIVATE
            )
            val entries = ArrayList<NativeOfflineKnowledgeMatcher.Entry>()
            for ((key, rawValue) in preferences.all) {
                if (!key.startsWith(STORAGE_PREFIX) || rawValue !is String || rawValue.isBlank()) continue
                val expectedPackId = key.removePrefix(STORAGE_PREFIX)
                val pack = JSONObject(rawValue)
                if (pack.optString("id") != expectedPackId) continue
                val packEntries = pack.optJSONArray("entries") ?: continue
                for (index in 0 until packEntries.length()) {
                    val item = packEntries.optJSONObject(index) ?: continue
                    val question = item.optString("question").trim()
                    val answer = item.optString("answer").trim()
                    if (question.isEmpty() || answer.isEmpty()) continue
                    val keywordArray = item.optJSONArray("keywords") ?: continue
                    val keywords = ArrayList<String>(keywordArray.length())
                    for (keywordIndex in 0 until keywordArray.length()) {
                        val keyword = keywordArray.optString(keywordIndex).trim()
                        if (keyword.isNotEmpty()) keywords.add(keyword)
                    }
                    entries.add(NativeOfflineKnowledgeMatcher.Entry(question, answer, keywords))
                }
            }
            NativeOfflineKnowledgeMatcher.search(rawQuery, entries)?.answer
        } catch (_: Exception) {
            // Invalid/unavailable Preferences cache must never block the existing React knowledge path.
            null
        }
    }
}
