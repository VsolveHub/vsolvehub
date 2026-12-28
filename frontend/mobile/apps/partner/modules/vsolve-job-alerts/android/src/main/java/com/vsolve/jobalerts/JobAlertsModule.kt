package com.vsolve.jobalerts

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * `VsolveJobAlerts`, as the partner app's JavaScript sees it (`src/features/job-alerts/native.ts`).
 *
 * The ringing itself never goes through here: it happens in `JobAlertNotificationExtension` with
 * the app closed. This is the app's view of it: the phone's settings, the page that fixes each,
 * the rings waiting to be reported, and stopping a ring once an offer is answered in the app.
 */
class JobAlertsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("VsolveJobAlerts")

    Function("getStatus") {
      JobAlertPhone.status(context)
    }

    Function("openSettings") { kind: String ->
      JobAlertPhone.openSettings(context, appContext.currentActivity, kind)
    }

    Function("takeReceipts") {
      JobAlertReceipts.take(context)
    }

    Function("cancelAlert") { key: String ->
      JobAlertNotifier.cancel(context, key)
      IncomingJobActivity.closeFor(key)
      FloatingOfferCard.close(key)
    }

    // 1.5.2: rings for every push the server marks `ring`, whatever the kind of offer. The app's
    // own in-screen ring stays off only on a build that answers true here.
    Function("ringsMarkedAlerts") {
      true
    }

    // 1.5.3: the offer cards (full screen over the lock screen, floating over other apps).
    Function("drawsOfferCards") {
      true
    }
  }
}
