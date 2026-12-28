package com.vsolve.jobalerts

import org.json.JSONObject

/**
 * One alert this module rings for, read from a push's `data` (`apps.mobile.onesignal_delivery`).
 *
 * The module keeps **no list of job types**. It rings for any push the server marks `ring`
 * (`onesignal_delivery.ring_data`): visit, ride, parcel, enquiry and crew offers today, and any
 * kind added to the server's list later, with no new build. Until 1.5.1 the module kept its own
 * list; it fell behind the server's, and enquiry and crew offers reached phones as a single beep.
 *
 * The one other alert is the setup's test (`partner.job_alert_test`), which has its own button.
 * Every other push is left to OneSignal to draw as usual.
 */
data class JobAlert(
  /** The setup's test alert, not a job. */
  val isTest: Boolean,
  /** The offer id (or the test's own id): the key for the notification and its receipt. */
  val key: String,
  val title: String,
  val body: String,
  /** The full-screen heading, from the server ("New enquiry", "New ride request"). */
  val label: String,
  /**
   * When the ring and the alert end (epoch ms, this phone's clock): the moment the push arrived
   * plus the seconds the server said were left. The phone's clock is only ever compared with
   * itself, so a phone set minutes fast or slow still rings for the right length.
   */
  val expiresAtMillis: Long,
  /** Whether Accept and Not for me are on the alert. A crew offer is answered on its own screen. */
  val answerable: Boolean,
  /** The push's `data`, as sent: a tap hands it to the app's own push routing. */
  val data: String,
  /** When the push landed (this phone's clock): the start of the card's countdown ring. */
  val arrivedAtMillis: Long = expiresAtMillis,
  /** The card the server sent for this offer (1.5.3), or null for the plain layout. */
  val card: OfferCard? = null,
) {
  /** Whether the card has Decline and Accept. A crew card has them too: both open the crew offer. */
  val hasAnswerButtons: Boolean get() = !isTest && (answerable || card != null)

  val notificationId: Int get() = key.hashCode()

  companion object {
    const val TEST_PURPOSE = "partner.job_alert_test"

    /** A test alert rings for this long: long enough to hear with the phone in a pocket. */
    private const val TEST_RING_MILLIS = 30_000L

    /** A marked push with no `ring_seconds` rings for this long, like a visit offer. */
    private const val FALLBACK_RING_MILLIS = 45_000L

    private const val DEFAULT_LABEL = "New job"

    fun from(data: JSONObject?, title: String?, body: String?, nowMillis: Long): JobAlert? {
      if (data == null) return null
      if (data.optString("purpose") == TEST_PURPOSE) {
        return JobAlert(
          isTest = true,
          key = data.optString("test_id").takeIf { it.isNotBlank() } ?: "job-alert-test",
          title = title?.takeIf { it.isNotBlank() } ?: "Test job alert",
          body = body ?: "",
          label = "Test job alert",
          expiresAtMillis = nowMillis + TEST_RING_MILLIS,
          answerable = false,
          data = data.toString(),
          arrivedAtMillis = nowMillis,
        )
      }
      if (!data.optBoolean("ring", false)) return null

      val seconds = data.optLong("ring_seconds", 0L)
      val ringMillis = if (seconds > 0) seconds * 1000L else FALLBACK_RING_MILLIS
      val label = data.optString("ring_label").takeIf { it.isNotBlank() } ?: DEFAULT_LABEL
      val what = listOf(data.optString("service_label"), data.optString("area"))
        .filter { it.isNotBlank() }
        .joinToString(" · ")
      return JobAlert(
        isTest = false,
        key = data.optString("offer_id").takeIf { it.isNotBlank() } ?: "job-${data.toString().hashCode()}",
        title = title?.takeIf { it.isNotBlank() } ?: label,
        body = body?.takeIf { it.isNotBlank() } ?: what,
        label = label,
        expiresAtMillis = nowMillis + ringMillis,
        answerable = data.optBoolean("ring_buttons", false),
        data = data.toString(),
        arrivedAtMillis = nowMillis,
        card = OfferCard.from(data),
      )
    }
  }
}
