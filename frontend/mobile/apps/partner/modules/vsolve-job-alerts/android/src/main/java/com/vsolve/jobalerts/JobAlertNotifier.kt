package com.vsolve.jobalerts

import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Draws and rings a job alert, the way a ride-hailing driver app does.
 *
 * ## Why it rings on silent and through Do Not Disturb
 *
 * The channel's sound plays on the **alarm** stream (`USAGE_ALARM`). Silent and vibrate mode mute
 * the ringer and notification streams, not the alarm stream, and Do Not Disturb lets alarms through
 * unless the Partner turned that off. For an offer open two minutes or less, `FLAG_INSISTENT`
 * repeats the sound until the alert is answered, opened from the shade, or cancelled; a longer
 * one plays the 24-second ring once. `setTimeoutAfter` removes the alert the moment the offer's
 * answer window closes, so it never rings for a job that is gone. No background service is
 * needed: the system plays the sound.
 *
 * Only pushes the server marks `ring` (job offers) and the setup's test alert come here
 * (`JobAlert.from`). Every other notification stays an ordinary one.
 *
 * ## Where the card shows (1.5.3)
 *
 * - Locked or asleep: the full-screen card (`IncomingJobActivity`), through the full-screen intent.
 * - In use, with this app in the background and "Display over other apps" allowed: the floating
 *   card (`FloatingOfferCard`), and the ring on [CARD_CHANNEL_ID], which rings without a heads-up
 *   banner so the offer is not shown twice.
 * - In use otherwise (this app open, no permission): the heads-up banner, as before.
 */
object JobAlertNotifier {
  /**
   * Android keeps a channel's original sound. The numeric sound ID saved by 1.5.2 went stale
   * in 1.5.3, so both v2 channels start with a stable resource name under new channel IDs.
   */
  const val CHANNEL_ID = "vsolve_job_alerts_v2"

  /**
   * The same ring for an offer the floating card shows: a channel below "high" importance makes
   * the sound and the vibration without the heads-up banner on top of the card.
   */
  const val CARD_CHANNEL_ID = "vsolve_job_alerts_card_v2"
  private const val TAG = "vsolve-job-alert"
  private const val SOUND_NAME = "booking_alert"
  private val VIBRATION = longArrayOf(0, 600, 400, 600, 400, 600)

  /** Offers open this long or less ring until answered; longer ones ring once (24 seconds). */
  private const val REPEAT_RING_UP_TO_MILLIS = 120_000L

  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    ensureChannel(context, manager, CHANNEL_ID, "Job offers", NotificationManager.IMPORTANCE_HIGH)
    ensureChannel(context, manager, CARD_CHANNEL_ID, "Job offers on screen", NotificationManager.IMPORTANCE_DEFAULT)
    manager.deleteNotificationChannel("vsolve_job_alerts_v1")
    manager.deleteNotificationChannel("vsolve_job_alerts_card_v1")
  }

  @RequiresApi(Build.VERSION_CODES.O)
  private fun ensureChannel(context: Context, manager: NotificationManager, id: String, name: String, importance: Int) {
    if (manager.getNotificationChannel(id) != null) return
    val channel = NotificationChannel(id, name, importance).apply {
      description = "Rings for new jobs while you are online, even on silent."
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      enableVibration(true)
      vibrationPattern = VIBRATION
      // Honoured once the Partner allows it for this channel; the alarm stream covers the rest.
      setBypassDnd(true)
      setSound(
        soundUri(context),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ALARM)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
    }
    manager.createNotificationChannel(channel)
  }

  fun channel(context: Context): NotificationChannel? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
    return context.getSystemService(NotificationManager::class.java)?.getNotificationChannel(CHANNEL_ID)
  }

  fun show(context: Context, alert: JobAlert, nowMillis: Long) {
    ensureChannel(context)
    val ringFor = (alert.expiresAtMillis - nowMillis).coerceAtLeast(1_000L)
    val open = alertLink(alert, action = null)
    val floating = wantsFloatingCard(context) && FloatingOfferCard.show(context, alert)

    val builder = NotificationCompat.Builder(context, if (floating) CARD_CHANNEL_ID else CHANNEL_ID)
      .setSmallIcon(smallIcon(context))
      .setContentTitle(alert.title)
      .setContentText(alert.body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(alert.body))
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      // Before Android 8 the priority, not the channel, decides whether a banner drops down.
      .setPriority(if (floating) NotificationCompat.PRIORITY_DEFAULT else NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setSound(soundUri(context), android.media.AudioManager.STREAM_ALARM)
      .setVibrate(VIBRATION)
      .setAutoCancel(true)
      .setOngoing(false)
      .setTimeoutAfter(ringFor)
      .setWhen(alert.expiresAtMillis)
      .setUsesChronometer(true)
      .setChronometerCountDown(true)
      .setContentIntent(actionIntent(context, alert, open, requestCode = 0))
    if (!floating) builder.setFullScreenIntent(fullScreenIntent(context, alert), true)

    if (alert.isTest) {
      builder.addAction(0, "I heard it", actionIntent(context, alert, open, requestCode = 1))
    } else if (alert.answerable) {
      builder.addAction(0, "Accept", actionIntent(context, alert, alertLink(alert, "accept"), requestCode = 1))
      builder.addAction(0, "Not for me", actionIntent(context, alert, alertLink(alert, "decline"), requestCode = 2))
    }

    val notification = builder.build()
    if (ringFor <= REPEAT_RING_UP_TO_MILLIS) {
      // A short offer rings until it is answered or gone. A long one (a quote invitation can stay
      // open for hours) plays the 24-second ring once and then waits quietly in the shade until
      // it closes, rather than ringing for hours.
      notification.flags = notification.flags or Notification.FLAG_INSISTENT
    }
    try {
      NotificationManagerCompat.from(context).notify(TAG, alert.notificationId, notification)
    } catch (_: SecurityException) {
      // Notifications are switched off for the app. The setup screen says so; nothing to ring.
      return
    }
    JobAlertReceipts.record(context, alert, nowMillis)
  }

  /**
   * Whether this alert shows as the floating card: the phone is awake, unlocked and in use, this
   * app is not the one on screen (there its own offer sheet shows), and the Partner allowed it to
   * draw over other apps.
   */
  private fun wantsFloatingCard(context: Context): Boolean {
    if (!FloatingOfferCard.allowed(context)) return false
    val power = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
    if (!power.isInteractive) return false
    val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    if (keyguard?.isKeyguardLocked == true) return false
    val process = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(process)
    return process.importance != ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  /** Stops the ring and removes the alert for one offer (answered, here or anywhere). */
  fun cancel(context: Context, key: String) {
    NotificationManagerCompat.from(context).cancel(TAG, key.hashCode())
  }

  /**
   * The app's own deep link for an alert: the setup screen for the test, else
   * `job-alert?data=<the push's data>&action=<answer>`. The app routes that exactly as it routes a
   * tapped notification (`src/features/notifications/push-routing.ts`), so which screen each kind
   * of offer opens lives in JavaScript, fixable over the air, and never in this module.
   */
  fun alertLink(alert: JobAlert, action: String?): Uri =
    if (alert.isTest) {
      Uri.parse("$SCHEME://job-alerts?heard=1")
    } else {
      Uri.Builder()
        .scheme(SCHEME)
        .authority("job-alert")
        .appendQueryParameter("data", alert.data)
        .apply { if (action != null) appendQueryParameter("action", action) }
        .build()
    }

  /** `scheme` in app.config.ts. */
  private const val SCHEME = "vsolvepartner"

  private fun actionIntent(context: Context, alert: JobAlert, link: Uri, requestCode: Int): PendingIntent {
    val intent = Intent(context, JobAlertActionActivity::class.java)
      .putExtra(JobAlertActionActivity.EXTRA_KEY, alert.key)
      .setData(link)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(
      context,
      alert.notificationId * 4 + requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun fullScreenIntent(context: Context, alert: JobAlert): PendingIntent {
    val intent = IncomingJobActivity.intent(context, alert)
    return PendingIntent.getActivity(
      context,
      alert.notificationId * 4 + 3,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  /** The bundled `booking_alert` sound (copied into the app's raw resources by the OneSignal plugin). */
  private fun soundUri(context: Context): Uri {
    val id = context.resources.getIdentifier(SOUND_NAME, "raw", context.packageName)
    return if (id != 0) {
      Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${context.packageName}/raw/$SOUND_NAME")
    } else {
      android.provider.Settings.System.DEFAULT_ALARM_ALERT_URI
    }
  }

  /** OneSignal's monochrome status-bar icon (from `smallIcons` in app.config.ts), else the app's. */
  private fun smallIcon(context: Context): Int {
    val oneSignal = context.resources.getIdentifier("ic_stat_onesignal_default", "drawable", context.packageName)
    return if (oneSignal != 0) oneSignal else context.applicationInfo.icon
  }

  /** The launcher activity, for opening the app on a link. */
  fun launchComponent(context: Context): ComponentName? =
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.component
}
