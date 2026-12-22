package com.vsolve.jobalerts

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
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Draws and rings a job alert, the way a ride-hailing driver app does.
 *
 * ## Why it rings on silent and through Do Not Disturb
 *
 * The channel's sound plays on the **alarm** stream (`USAGE_ALARM`). Silent and vibrate mode mute
 * the ringer and notification streams, not the alarm stream, and Do Not Disturb lets alarms through
 * unless the Partner turned that off. `FLAG_INSISTENT` repeats the sound until the alert is
 * answered, opened from the shade, or cancelled; `setTimeoutAfter` cancels it the moment the
 * offer's answer window closes, so it never rings for a job that is gone. No background service is
 * needed: the system plays the sound.
 *
 * Only job offers and the setup's test alert come here, and only while the Partner is online (an
 * offline Partner is sent no offers). Every other notification stays an ordinary one.
 */
object JobAlertNotifier {
  /** A new channel id, because a channel's sound and audio usage cannot change after creation. */
  const val CHANNEL_ID = "vsolve_job_alerts_v1"
  private const val TAG = "vsolve-job-alert"
  private const val SOUND_NAME = "booking_alert"
  private val VIBRATION = longArrayOf(0, 600, 400, 600, 400, 600)

  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(CHANNEL_ID, "Job offers", NotificationManager.IMPORTANCE_HIGH).apply {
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

    val builder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(smallIcon(context))
      .setContentTitle(alert.title)
      .setContentText(alert.body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(alert.body))
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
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
      .setFullScreenIntent(fullScreenIntent(context, alert), true)

    when (alert.kind) {
      JobAlert.Kind.OFFER, JobAlert.Kind.RIDE_OFFER, JobAlert.Kind.ENQUIRY_VISIT_OFFER, JobAlert.Kind.ENQUIRY_INVITATION -> {
        builder.addAction(0, "Accept", actionIntent(context, alert, alertLink(alert, "accept"), requestCode = 1))
        builder.addAction(0, "Not for me", actionIntent(context, alert, alertLink(alert, "decline"), requestCode = 2))
      }
      JobAlert.Kind.TEST -> {
        builder.addAction(0, "I heard it", actionIntent(context, alert, open, requestCode = 1))
      }
    }

    val notification = builder.build()
    notification.flags = notification.flags or Notification.FLAG_INSISTENT
    try {
      NotificationManagerCompat.from(context).notify(TAG, alert.notificationId, notification)
    } catch (_: SecurityException) {
      // Notifications are switched off for the app. The setup screen says so; nothing to ring.
      return
    }
    JobAlertReceipts.record(context, alert, nowMillis)
  }

  /** Stops the ring and removes the alert for one offer (answered, here or anywhere). */
  fun cancel(context: Context, key: String) {
    NotificationManagerCompat.from(context).cancel(TAG, key.hashCode())
  }

  /** The app's own deep link for an alert: this offer (visit, ride or enquiry), or the setup screen. */
  fun alertLink(alert: JobAlert, action: String?): Uri = when (alert.kind) {
    JobAlert.Kind.OFFER -> offerLink("work", "offers", alert.key, action)
    JobAlert.Kind.RIDE_OFFER -> offerLink("rides", "offer", alert.key, action)
    JobAlert.Kind.ENQUIRY_VISIT_OFFER, JobAlert.Kind.ENQUIRY_INVITATION ->
      Uri.Builder()
        .scheme(SCHEME)
        .authority("enquiry-offer")
        .appendQueryParameter("invitation", alert.key)
        .apply { if (action != null) appendQueryParameter("action", action) }
        .build()
    JobAlert.Kind.TEST -> Uri.parse("$SCHEME://job-alerts?heard=1")
  }

  private fun offerLink(authority: String, path: String, offerId: String, action: String?): Uri =
    Uri.Builder()
      .scheme(SCHEME)
      .authority(authority)
      .appendPath(path)
      .appendQueryParameter("offer", offerId)
      .apply { if (action != null) appendQueryParameter("action", action) }
      .build()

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
      Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${context.packageName}/$id")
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
