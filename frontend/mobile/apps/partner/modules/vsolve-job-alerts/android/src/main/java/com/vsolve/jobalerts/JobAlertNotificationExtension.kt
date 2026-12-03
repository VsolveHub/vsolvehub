package com.vsolve.jobalerts

import androidx.annotation.Keep
import com.onesignal.notifications.INotificationReceivedEvent
import com.onesignal.notifications.INotificationServiceExtension

/**
 * OneSignal calls this for every push before drawing it, with the app open or closed
 * (registered by the `com.onesignal.NotificationServiceExtension` meta-data in this module's
 * manifest).
 *
 * A job offer or the setup's test alert is drawn by `JobAlertNotifier` instead: OneSignal's own
 * notification rings once on the notification stream, which silent mode and Do Not Disturb mute.
 * Every other push is left exactly as OneSignal would draw it.
 */
@Keep
class JobAlertNotificationExtension : INotificationServiceExtension {
  override fun onNotificationReceived(event: INotificationReceivedEvent) {
    val notification = event.notification
    val now = System.currentTimeMillis()
    val alert = JobAlert.from(notification.additionalData, notification.title, notification.body, now) ?: return
    event.preventDefault()
    JobAlertNotifier.show(event.context, alert, now)
  }
}
