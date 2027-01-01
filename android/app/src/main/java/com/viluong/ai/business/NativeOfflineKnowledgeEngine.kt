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
    // Keep this allowlist identical to OFFLINE_KNOWLEDGE_PACKS in
    // src/services/offlineKnowledgeEngine.ts. Old/orphaned keys are not searchable.
    private val SUPPORTED_PACK_IDS = setOf(
        "bách-khoa", "khoa-hoc-giao-duc", "lich-van-hoa-viet", "tu-dien-ngon-ngu",
        "lich-su", "dia-ly", "thien-van", "toan-hoc", "vat-ly", "hoa-hoc",
        "sinh-hoc", "suc-khoe", "cong-nghe-dien-tu", "doi-song", "phap-luat",
        "may-moc-giay-da", "ba-lo-tui-xach", "vat-lieu-da-keo",
        "quy-trinh-san-xuat", "bao-tri-sua-loi", "may-dap-in-logo"
    )

    fun answer(context: Context, rawQuery: String): String? {
        if (rawQuery.isBlank()) return null
        return try {
            val preferences = context.applicationContext.getSharedPreferences(
                PREFERENCES_GROUP,
                Context.MODE_PRIVATE
            )
            val entries = ArrayList<NativeOfflineKnowledgeMatcher.Entry>()
            for (packId in SUPPORTED_PACK_IDS) {
                try {
                    val rawValue = preferences.getString(STORAGE_PREFIX + packId, null) ?: continue
                    if (rawValue.isBlank()) continue
                    val pack = JSONObject(rawValue)
                    if (pack.optString("id") != packId) continue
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
                } catch (_: Exception) {
                    // Match React's per-pack isolation: skip one damaged pack, keep searching the others.
                    continue
                }
            }
            val match = NativeOfflineKnowledgeMatcher.search(rawQuery, entries) ?: return null
            "Theo thư viện kiến thức offline — ${match.title}:\n${match.answer}\n\n(Lưu ý: kiến thức tham khảo; đối chiếu tài liệu nhà sản xuất hoặc quy định hiện hành khi áp dụng.)"
        } catch (_: Exception) {
            // Invalid/unavailable Preferences cache must never block the existing React knowledge path.
            null
        }
    }
}
