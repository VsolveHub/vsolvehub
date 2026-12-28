package com.vsolve.jobalerts

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.WindowInsetsController
import android.view.WindowManager
import org.json.JSONObject
import java.lang.ref.WeakReference

/**
 * The full-screen offer card over the lock screen, like an incoming call (the alert's full-screen
 * intent). Android shows it on a locked or sleeping phone; on a phone in use the floating card
 * (`FloatingOfferCard`) or the heads-up banner shows instead.
 *
 * One layout per kind of offer (`OfferCardViews.fullScreen`, the canvas's full-screen cards),
 * drawn from the card the server sent with the push. A push with no card gets the plain layout
 * from its title and body.
 */
class IncomingJobActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private var key: String? = null
  private var clock: CardClock? = null
  private var built: BuiltCard? = null
  private var shownAt = 0L

  private val tick = object : Runnable {
    override fun run() {
      val now = System.currentTimeMillis()
      val current = clock ?: return
      if (current.left(now) <= 0L) {
        finish()
        return
      }
      built?.tick(now)
      handler.postDelayed(this, 500)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    showOverLockScreen()
    current = WeakReference(this)
    bind(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    bind(intent)
  }

  override fun onDestroy() {
    handler.removeCallbacks(tick)
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  private fun bind(intent: Intent) {
    key = intent.getStringExtra(EXTRA_KEY)
    val expiresAt = intent.getLongExtra(EXTRA_EXPIRES_AT, 0L)
    val arrivedAt = intent.getLongExtra(EXTRA_ARRIVED_AT, expiresAt)
    val isTest = intent.getBooleanExtra(EXTRA_TEST, false)
    val answers = intent.getBooleanExtra(EXTRA_ANSWERS, false)
    val label = intent.getStringExtra(EXTRA_LABEL)?.takeIf { it.isNotBlank() } ?: "New job"
    val plain = PlainAlert(label, intent.getStringExtra(EXTRA_TITLE).orEmpty(), intent.getStringExtra(EXTRA_BODY).orEmpty())
    val card = if (isTest) null else OfferCard.from(parse(intent.getStringExtra(EXTRA_DATA)))
    val openLink = intent.getStringExtra(EXTRA_OPEN_LINK)?.let(Uri::parse)
    val acceptLink = intent.getStringExtra(EXTRA_ACCEPT_LINK)?.let(Uri::parse)
    val declineLink = intent.getStringExtra(EXTRA_DECLINE_LINK)?.let(Uri::parse)

    val actions = CardActions(
      accept = acceptLink?.takeIf { answers }?.let { link -> guarded { answer(link) } },
      decline = declineLink?.takeIf { answers }?.let { link -> guarded { answer(link) } },
      // The test's "I heard it"; or an alert with no answers, which only opens the app.
      open = openLink?.let { link -> guarded { answer(link) } },
      openLabel = if (isTest) "I heard it" else "Open",
      silence = { silence() },
    )
    val cardClock = CardClock(arrivedAt, expiresAt)
    val view = OfferCardViews(this).fullScreen(card, plain, cardClock, actions)
    clock = cardClock
    built = view
    shownAt = SystemClock.uptimeMillis()
    setContentView(view.view)
    matchSystemBars(card?.isNavy == true)
    // The buttons come alive after a second: a phone waking in a pocket must not answer itself.
    view.buttons?.let { buttons ->
      buttons.alpha = 0.55f
      buttons.animate().alpha(1f).setStartDelay(TAP_GUARD_MILLIS).setDuration(150).start()
    }

    handler.removeCallbacks(tick)
    if (expiresAt > 0) handler.post(tick)
  }

  private fun guarded(action: () -> Unit): () -> Unit = {
    if (SystemClock.uptimeMillis() - shownAt >= TAP_GUARD_MILLIS) action()
  }

  /** Stops the ring; the card stays until it is answered or the time runs out. */
  private fun silence() {
    key?.let { JobAlertNotifier.cancel(this, it) }
  }

  private fun answer(link: Uri) {
    key?.let {
      JobAlertNotifier.cancel(this, it)
      FloatingOfferCard.close(it)
    }
    val keyguard = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && keyguard?.isKeyguardLocked == true) {
      // The answer is sent by the app, which needs the phone unlocked: ask once, then open it.
      keyguard.requestDismissKeyguard(
        this,
        object : KeyguardManager.KeyguardDismissCallback() {
          override fun onDismissSucceeded() {
            JobAlertActionActivity.openApp(this@IncomingJobActivity, link)
            finish()
          }
        },
      )
    } else {
      JobAlertActionActivity.openApp(this, link)
      finish()
    }
  }

  private fun showOverLockScreen() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
      )
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  /** The status and navigation bars take the card's own colour, with icons that read on it. */
  @Suppress("DEPRECATION")
  private fun matchSystemBars(navy: Boolean) {
    val background = if (navy) CardColors.NAVY else CardColors.CREAM
    window.statusBarColor = background
    window.navigationBarColor = background
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      window.insetsController?.setSystemBarsAppearance(if (navy) 0 else light, light)
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
      val flags = window.decorView.systemUiVisibility
      window.decorView.systemUiVisibility = if (navy) flags and light.inv() else flags or light
    }
  }

  private fun parse(raw: String?): JSONObject? = try {
    raw?.let(::JSONObject)
  } catch (_: Exception) {
    null
  }

  companion object {
    private const val EXTRA_KEY = "com.vsolve.jobalerts.KEY"
    private const val EXTRA_TEST = "com.vsolve.jobalerts.TEST"
    private const val EXTRA_LABEL = "com.vsolve.jobalerts.LABEL"
    private const val EXTRA_ANSWERS = "com.vsolve.jobalerts.ANSWERS"
    private const val EXTRA_TITLE = "com.vsolve.jobalerts.TITLE"
    private const val EXTRA_BODY = "com.vsolve.jobalerts.BODY"
    private const val EXTRA_DATA = "com.vsolve.jobalerts.DATA"
    private const val EXTRA_ARRIVED_AT = "com.vsolve.jobalerts.ARRIVED_AT"
    private const val EXTRA_EXPIRES_AT = "com.vsolve.jobalerts.EXPIRES_AT"
    private const val EXTRA_OPEN_LINK = "com.vsolve.jobalerts.OPEN_LINK"
    private const val EXTRA_ACCEPT_LINK = "com.vsolve.jobalerts.ACCEPT_LINK"
    private const val EXTRA_DECLINE_LINK = "com.vsolve.jobalerts.DECLINE_LINK"

    /** Taps in the card's first second are ignored (a pocket, a hand already moving). */
    internal const val TAP_GUARD_MILLIS = 1_000L

    private var current: WeakReference<IncomingJobActivity>? = null

    fun intent(context: Context, alert: JobAlert): Intent =
      Intent(context, IncomingJobActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
        .putExtra(EXTRA_KEY, alert.key)
        .putExtra(EXTRA_TEST, alert.isTest)
        .putExtra(EXTRA_LABEL, alert.label)
        .putExtra(EXTRA_ANSWERS, alert.hasAnswerButtons)
        .putExtra(EXTRA_TITLE, alert.title)
        .putExtra(EXTRA_BODY, alert.body)
        .putExtra(EXTRA_DATA, alert.data)
        .putExtra(EXTRA_ARRIVED_AT, alert.arrivedAtMillis)
        .putExtra(EXTRA_EXPIRES_AT, alert.expiresAtMillis)
        .putExtra(EXTRA_OPEN_LINK, JobAlertNotifier.alertLink(alert, null).toString())
        .putExtra(EXTRA_ACCEPT_LINK, JobAlertNotifier.alertLink(alert, "accept").toString())
        .putExtra(EXTRA_DECLINE_LINK, JobAlertNotifier.alertLink(alert, "decline").toString())

    /** Closes the screen if it is showing this alert (answered from the banner or the app). */
    fun closeFor(key: String?) {
      val activity = current?.get() ?: return
      if (key == null || activity.key == key) activity.finish()
    }
  }
}
