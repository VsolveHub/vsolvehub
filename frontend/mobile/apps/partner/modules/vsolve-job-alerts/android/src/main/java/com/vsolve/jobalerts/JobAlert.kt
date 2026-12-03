package com.vsolve.jobalerts

import org.json.JSONObject

/**
 * One alert this module rings for, read from a push's `data` (`apps.mobile.onesignal_delivery`).
 *
 * Two kinds: a real visit offer (`partner.offer_created`) and the setup's test alert
 * (`partner.job_alert_test`). Every other push is left to OneSignal to draw as usual.
 */
data class JobAlert(
  val kind: Kind,
  /** The offer id, or the test's own id: the key for the notification and its receipt. */
  val key: String,
  val title: String,
  val body: String,
  /** When the offer's answer window closes (epoch ms). The ring never outlives it. */
  val expiresAtMillis: Long,
) {
  enum class Kind { OFFER, TEST }

  val notificationId: Int get() = key.hashCode()

  companion object {
    const val OFFER_PURPOSE = "partner.offer_created"
    const val TEST_PURPOSE = "partner.job_alert_test"

    /** A test alert rings for this long: long enough to hear with the phone in a pocket. */
    private const val TEST_RING_MILLIS = 30_000L

    /** An offer with no readable deadline rings for at most this long. */
    private const val FALLBACK_RING_MILLIS = 45_000L

    fun from(data: JSONObject?, title: String?, body: String?, nowMillis: Long): JobAlert? {
      if (data == null) return null
      return when (data.optString("purpose")) {
        OFFER_PURPOSE -> {
          val offerId = data.optString("offer_id").takeIf { it.isNotBlank() } ?: return null
          val deadline = parseInstant(data.optString("expires_at")) ?: (nowMillis + FALLBACK_RING_MILLIS)
          if (deadline <= nowMillis) return null
          JobAlert(
            kind = Kind.OFFER,
            key = offerId,
            title = title?.takeIf { it.isNotBlank() } ?: "New job",
            body = body?.takeIf { it.isNotBlank() } ?: data.optString("service_label"),
            expiresAtMillis = deadline,
          )
        }
        TEST_PURPOSE -> JobAlert(
          kind = Kind.TEST,
          key = data.optString("test_id").takeIf { it.isNotBlank() } ?: "job-alert-test",
          title = title?.takeIf { it.isNotBlank() } ?: "Test job alert",
          body = body ?: "",
          expiresAtMillis = nowMillis + TEST_RING_MILLIS,
        )
        else -> null
      }
    }

    private val ISO = Regex(
      """^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$""",
    )

    /**
     * Django's `isoformat()` (`2026-12-02T10:31:05.123456+05:30` or `...Z`) as epoch ms.
     *
     * By hand rather than `java.time`, which older Android versions the app still supports do not
     * have without desugaring; and `SimpleDateFormat` misreads six-digit fractions as milliseconds.
     */
    internal fun parseInstant(value: String?): Long? {
      val match = ISO.matchEntire(value?.trim() ?: return null) ?: return null
      val parts = match.groupValues
      val calendar = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"))
      calendar.clear()
      calendar.set(
        parts[1].toInt(),
        parts[2].toInt() - 1,
        parts[3].toInt(),
        parts[4].toInt(),
        parts[5].toInt(),
        parts[6].toInt(),
      )
      val millis = parts[7].padEnd(3, '0').take(3).toIntOrNull() ?: 0
      val zone = parts[8]
      val offsetMillis = if (zone == "Z") {
        0L
      } else {
        val sign = if (zone[0] == '-') -1 else 1
        sign * (zone.substring(1, 3).toLong() * 3_600_000L + zone.substring(4, 6).toLong() * 60_000L)
      }
      return calendar.timeInMillis + millis - offsetMillis
    }
  }
}
