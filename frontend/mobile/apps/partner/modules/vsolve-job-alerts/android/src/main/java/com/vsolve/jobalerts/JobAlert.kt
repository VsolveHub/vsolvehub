package com.vsolve.jobalerts

import org.json.JSONObject

/**
 * One alert this module rings for, read from a push's `data` (`apps.mobile.onesignal_delivery`).
 *
 * Five kinds: a real visit offer (`partner.offer_created`), a ride or parcel offer
 * (`rides.rides_offer_new`, `rides.parcel_offer_new`), the two enquiry offers (a visit at the time
 * the customer picked, `m2.fixed_visit_offer.received`, and a quote invitation,
 * `m2.invitation.received`) and the setup's test alert (`partner.job_alert_test`). Every other
 * push is left to OneSignal to draw as usual.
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
  enum class Kind { OFFER, RIDE_OFFER, ENQUIRY_VISIT_OFFER, ENQUIRY_INVITATION, TEST }

  val notificationId: Int get() = key.hashCode()

  /** An enquiry offer (fixed visit or quote invitation): `key` is the invitation id. */
  val isEnquiry: Boolean get() = kind == Kind.ENQUIRY_VISIT_OFFER || kind == Kind.ENQUIRY_INVITATION

  companion object {
    const val OFFER_PURPOSE = "partner.offer_created"
    const val TEST_PURPOSE = "partner.job_alert_test"
    val RIDE_OFFER_PURPOSES = setOf("rides.rides_offer_new", "rides.parcel_offer_new")
    const val FIXED_VISIT_PURPOSE = "m2.fixed_visit_offer.received"
    const val INVITATION_PURPOSE = "m2.invitation.received"

    /** A test alert rings for this long: long enough to hear with the phone in a pocket. */
    private const val TEST_RING_MILLIS = 30_000L

    /** An offer with no readable deadline rings for at most this long. */
    private const val FALLBACK_RING_MILLIS = 45_000L

    fun from(data: JSONObject?, title: String?, body: String?, nowMillis: Long): JobAlert? {
      if (data == null) return null
      val purpose = data.optString("purpose")
      return when (purpose) {
        OFFER_PURPOSE, in RIDE_OFFER_PURPOSES -> {
          val isRide = purpose in RIDE_OFFER_PURPOSES
          val offerId = data.optString("offer_id").takeIf { it.isNotBlank() } ?: return null
          val deadline = parseInstant(data.optString("expires_at")) ?: (nowMillis + FALLBACK_RING_MILLIS)
          if (deadline <= nowMillis) return null
          JobAlert(
            kind = if (isRide) Kind.RIDE_OFFER else Kind.OFFER,
            key = offerId,
            title = title?.takeIf { it.isNotBlank() } ?: if (isRide) "New ride request" else "New job",
            body = body?.takeIf { it.isNotBlank() } ?: data.optString("service_label"),
            expiresAtMillis = deadline,
          )
        }
        FIXED_VISIT_PURPOSE, INVITATION_PURPOSE -> {
          val isVisit = purpose == FIXED_VISIT_PURPOSE
          val offerId = data.optString("offer_id").takeIf { it.isNotBlank() } ?: return null
          val deadline = parseInstant(data.optString("expires_at")) ?: (nowMillis + FALLBACK_RING_MILLIS)
          if (deadline <= nowMillis) return null
          val what = listOf(data.optString("service_label"), data.optString("area"))
            .filter { it.isNotBlank() }
            .joinToString(" · ")
          JobAlert(
            kind = if (isVisit) Kind.ENQUIRY_VISIT_OFFER else Kind.ENQUIRY_INVITATION,
            key = offerId,
            title = title?.takeIf { it.isNotBlank() } ?: if (isVisit) "New visit offer" else "New enquiry",
            body = body?.takeIf { it.isNotBlank() } ?: what,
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
