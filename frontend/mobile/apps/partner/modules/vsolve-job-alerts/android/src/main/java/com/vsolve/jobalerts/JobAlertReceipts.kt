package com.vsolve.jobalerts

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * "This phone rang for offer X at T", kept until the app next opens and reports it
 * (`POST /mobile/partner/job-alerts/receipts/`).
 *
 * The ring happens with the app closed, and this module has no session to call the server with,
 * so the receipt waits here. The server judges a phone only by receipts from a build that sends
 * them: two offers in a row with none means the phone stopped ringing, and the setup is asked
 * for again. Test alerts are not receipts: they prove the setup, not a job.
 */
object JobAlertReceipts {
  private const val PREFS = "vsolve_job_alerts"
  private const val KEY = "receipts"
  private const val LIMIT = 50

  /** An offer id the server can read. Anything else would fail the whole batch it is sent in. */
  private val UUID_SHAPE = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

  /**
   * Every offer that rang, whatever its kind. The server stamps the ones that are visit offers
   * (`PartnerOffer.alerted_at`) and ignores the rest, so this module needs no list of kinds.
   */
  @Synchronized
  fun record(context: Context, alert: JobAlert, nowMillis: Long) {
    if (alert.isTest || !UUID_SHAPE.matches(alert.key)) return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val existing = JSONArray(prefs.getString(KEY, "[]") ?: "[]")
    for (index in 0 until existing.length()) {
      if (existing.optJSONObject(index)?.optString("offer_id") == alert.key) return
    }
    existing.put(JSONObject().put("offer_id", alert.key).put("alerted_at", iso(nowMillis)))
    val trimmed = JSONArray()
    val start = (existing.length() - LIMIT).coerceAtLeast(0)
    for (index in start until existing.length()) trimmed.put(existing.get(index))
    prefs.edit().putString(KEY, trimmed.toString()).apply()
  }

  /** Every waiting receipt, removed as it is handed over. The caller re-sends on failure. */
  @Synchronized
  fun take(context: Context): List<Map<String, String>> {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val existing = JSONArray(prefs.getString(KEY, "[]") ?: "[]")
    prefs.edit().remove(KEY).apply()
    val result = mutableListOf<Map<String, String>>()
    for (index in 0 until existing.length()) {
      val row = existing.optJSONObject(index) ?: continue
      val offerId = row.optString("offer_id")
      val alertedAt = row.optString("alerted_at")
      if (offerId.isNotBlank() && alertedAt.isNotBlank()) {
        result.add(mapOf("offer_id" to offerId, "alerted_at" to alertedAt))
      }
    }
    return result
  }

  private fun iso(millis: Long): String {
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    return format.format(Date(millis))
  }
}
