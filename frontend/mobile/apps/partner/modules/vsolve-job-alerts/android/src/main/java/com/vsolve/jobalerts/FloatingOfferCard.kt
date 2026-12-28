package com.vsolve.jobalerts

import android.content.Context
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The floating offer card: a card at the bottom of the screen, over whatever app the Partner is
 * using, the way a ride-hailing driver app shows a request (the canvas's "Phone in use" page).
 *
 * Used only while the phone is unlocked and in use with this app in the background, and only when
 * the Partner allowed "Display over other apps"; otherwise the alert is the heads-up banner. The
 * rest of the screen keeps working: the window takes no focus and lets every touch outside it
 * through. It closes when the offer is answered (here, from the shade or in the app) or its time
 * runs out. Taps in its first second are ignored, so a Partner typing in another app cannot accept
 * a job by accident.
 */
internal object FloatingOfferCard {
  private val main = Handler(Looper.getMainLooper())
  private var shown: Shown? = null

  private class Shown(val key: String, val view: View, val manager: WindowManager, val tick: Runnable)

  /** Whether the Partner allowed this app to draw over other apps. */
  fun allowed(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)

  /**
   * Shows the card for `alert`, in place of any card already up. False when the phone refused the
   * window (the permission was just taken away, a phone maker's own block): the caller then rings
   * the heads-up banner instead, so the offer is never silent.
   */
  fun show(context: Context, alert: JobAlert): Boolean {
    if (Looper.myLooper() == Looper.getMainLooper()) return showNow(context, alert)
    val result = AtomicBoolean(false)
    val done = CountDownLatch(1)
    main.post {
      try {
        result.set(showNow(context, alert))
      } finally {
        done.countDown()
      }
    }
    // The push service waits briefly; a main thread this busy gets the banner instead.
    return done.await(2, TimeUnit.SECONDS) && result.get()
  }

  /** Closes the card if it shows `key` (or any card, for null). Safe from any thread. */
  fun close(key: String?) {
    if (Looper.myLooper() == Looper.getMainLooper()) closeNow(key) else main.post { closeNow(key) }
  }

  private fun showNow(context: Context, alert: JobAlert): Boolean {
    closeNow(null)
    val app = context.applicationContext
    val manager = app.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return false
    val themed = ContextThemeWrapper(app, android.R.style.Theme_DeviceDefault_Light_NoActionBar)
    val clock = CardClock(alert.arrivedAtMillis, alert.expiresAtMillis)
    val shownAt = SystemClock.uptimeMillis()
    fun guarded(action: () -> Unit): () -> Unit = {
      if (SystemClock.uptimeMillis() - shownAt >= IncomingJobActivity.TAP_GUARD_MILLIS) action()
    }

    val actions = CardActions(
      accept = if (alert.hasAnswerButtons) guarded { answer(app, alert, "accept") } else null,
      decline = if (alert.hasAnswerButtons) guarded { answer(app, alert, "decline") } else null,
      // A tap on the card itself opens the offer, to read it in full before answering.
      open = guarded { answer(app, alert, null) },
      openLabel = if (alert.isTest) "I heard it" else "Open",
      silence = { JobAlertNotifier.cancel(app, alert.key) },
    )
    val plain = PlainAlert(alert.label, alert.title, alert.body)
    val built = OfferCardViews(themed).floating(alert.card, plain, clock, actions)
    built.buttons?.let { buttons ->
      buttons.alpha = 0.55f
      buttons.animate().alpha(1f).setStartDelay(IncomingJobActivity.TAP_GUARD_MILLIS).setDuration(150).start()
    }

    @Suppress("DEPRECATION")
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      WindowManager.LayoutParams.TYPE_PHONE
    }
    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
      title = "VSolve job offer"
    }

    val tick = object : Runnable {
      override fun run() {
        val now = System.currentTimeMillis()
        if (clock.left(now) <= 0L) {
          closeNow(alert.key)
          return
        }
        built.tick(now)
        main.postDelayed(this, 500)
      }
    }
    return try {
      manager.addView(built.view, params)
      shown = Shown(alert.key, built.view, manager, tick)
      main.post(tick)
      true
    } catch (_: Exception) {
      // No permission after all, or the phone maker blocks pop-ups from the background.
      false
    }
  }

  /**
   * Stops the ring and opens the app on the answer, as the alert's own buttons do; the app sends
   * it. The app starts before the card goes, so Android counts the start as coming from a visible
   * window.
   */
  private fun answer(context: Context, alert: JobAlert, action: String?) {
    JobAlertNotifier.cancel(context, alert.key)
    JobAlertActionActivity.openApp(context, JobAlertNotifier.alertLink(alert, action))
    closeNow(alert.key)
  }

  private fun closeNow(key: String?) {
    val current = shown ?: return
    if (key != null && current.key != key) return
    main.removeCallbacks(current.tick)
    shown = null
    try {
      current.manager.removeView(current.view)
    } catch (_: Exception) {
      // Already gone with the process's windows.
    }
  }
}
