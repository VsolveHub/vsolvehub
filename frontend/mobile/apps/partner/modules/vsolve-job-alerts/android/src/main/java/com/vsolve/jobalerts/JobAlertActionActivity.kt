package com.vsolve.jobalerts

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle

/**
 * A tap on a job alert (the alert itself, Accept, Not for me, I heard it).
 *
 * Stops that alert's ring at once, then opens the app on the alert's link; the app sends the
 * answer (`features/offers/view/offer-inbox.tsx`). It has no screen of its own. An activity rather
 * than a broadcast receiver because Android 12+ refuses to open an activity from a receiver that a
 * notification started.
 */
class JobAlertActionActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    handle(intent)
    finish()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    handle(intent)
    finish()
  }

  private fun handle(intent: Intent?) {
    val key = intent?.getStringExtra(EXTRA_KEY)
    if (key != null) JobAlertNotifier.cancel(this, key)
    IncomingJobActivity.closeFor(key)
    FloatingOfferCard.close(key)
    val link = intent?.data ?: return
    openApp(this, link)
  }

  companion object {
    const val EXTRA_KEY = "com.vsolve.jobalerts.KEY"

    /**
     * Opens the app's own launcher activity on `link`, which Expo Router turns into a screen.
     * From an activity, or from the floating card (any context: it starts a new task).
     */
    fun openApp(context: Context, link: android.net.Uri) {
      val open = Intent(Intent.ACTION_VIEW, link)
        .setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      JobAlertNotifier.launchComponent(context)?.let { open.component = it }
      context.startActivity(open)
    }
  }
}
