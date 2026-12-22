package com.vsolve.jobalerts

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.lang.ref.WeakReference

/**
 * The incoming-job screen over the lock screen, like an incoming call (the alert's full-screen
 * intent). Android shows it on a locked or idle phone; on a phone in use it shows the heads-up
 * banner instead, with the same buttons.
 *
 * Plain Android views on purpose: it must appear in well under a second on a cold, locked phone,
 * before React Native could even start. It shows only what the alert itself carries (what, where,
 * what the Partner gets, the time left), never anything from the app's signed-in data.
 */
class IncomingJobActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private var key: String? = null
  private var expiresAt = 0L
  private lateinit var countdown: TextView

  private val tick = object : Runnable {
    override fun run() {
      val left = expiresAt - System.currentTimeMillis()
      if (left <= 0) {
        finish()
        return
      }
      val seconds = (left / 1000).toInt()
      // A quote invitation can stay open for hours: "2h 05m left" rather than "125:00 left".
      countdown.text = if (seconds >= 3600) {
        String.format("%dh %02dm left", seconds / 3600, (seconds % 3600) / 60)
      } else {
        String.format("%d:%02d left", seconds / 60, seconds % 60)
      }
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
    expiresAt = intent.getLongExtra(EXTRA_EXPIRES_AT, 0L)
    val isTest = intent.getBooleanExtra(EXTRA_TEST, false)
    val answerable = intent.getBooleanExtra(EXTRA_ANSWERABLE, false)
    // The server names the kind ("New enquiry"); this screen keeps no list of its own.
    val heading = (intent.getStringExtra(EXTRA_LABEL)?.takeIf { it.isNotBlank() } ?: "New job")
      .uppercase(java.util.Locale.ROOT)
    val title = intent.getStringExtra(EXTRA_TITLE).orEmpty()
    val body = intent.getStringExtra(EXTRA_BODY).orEmpty()
    val openLink = intent.getStringExtra(EXTRA_OPEN_LINK)?.let(Uri::parse)
    val acceptLink = intent.getStringExtra(EXTRA_ACCEPT_LINK)?.let(Uri::parse)
    val declineLink = intent.getStringExtra(EXTRA_DECLINE_LINK)?.let(Uri::parse)

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setBackgroundColor(NAVY)
      setPadding(dp(24), dp(64), dp(24), dp(32))
    }
    root.addView(text(heading, 14f, ORANGE, bold = true))
    root.addView(text(title, 28f, Color.WHITE, bold = true).withTopMargin(dp(20)))
    root.addView(text(body, 18f, MUTED, bold = false).withTopMargin(dp(12)))
    countdown = text("", 22f, ORANGE, bold = true).withTopMargin(dp(28))
    root.addView(countdown)
    root.addView(View(this), LinearLayout.LayoutParams(1, 0, 1f))

    if (!isTest && answerable && acceptLink != null) {
      root.addView(button("Accept", ORANGE, NAVY) { answer(acceptLink) }, buttonParams(dp(64)))
      if (declineLink != null) {
        root.addView(
          button("Not for me", Color.TRANSPARENT, Color.WHITE, outline = true) { answer(declineLink) },
          buttonParams(dp(56)).withTop(dp(12)),
        )
      }
    } else if (openLink != null) {
      // The test's "I heard it"; or a crew offer, answered on its own screen once the roster is
      // checked, so the alert only opens it.
      root.addView(button(if (isTest) "I heard it" else "Open", ORANGE, NAVY) { answer(openLink) }, buttonParams(dp(64)))
    }
    root.addView(
      button("Silence", Color.TRANSPARENT, MUTED, outline = false) { silence() },
      buttonParams(dp(48)).withTop(dp(8)),
    )
    setContentView(root)

    handler.removeCallbacks(tick)
    if (expiresAt > 0) handler.post(tick)
  }

  /** Stops the ring; the screen stays until answered or the time runs out. */
  private fun silence() {
    key?.let { JobAlertNotifier.cancel(this, it) }
  }

  private fun answer(link: Uri) {
    key?.let { JobAlertNotifier.cancel(this, it) }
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

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

  private fun text(value: String, sizeSp: Float, color: Int, bold: Boolean): TextView = TextView(this).apply {
    text = value
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
    setTextColor(color)
    gravity = Gravity.CENTER
    if (bold) setTypeface(typeface, Typeface.BOLD)
  }

  private fun button(label: String, fill: Int, textColor: Int, outline: Boolean = false, onTap: () -> Unit): Button =
    Button(this).apply {
      text = label
      isAllCaps = false
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
      setTextColor(textColor)
      setTypeface(typeface, Typeface.BOLD)
      background = GradientDrawable().apply {
        cornerRadius = dp(16).toFloat()
        setColor(fill)
        if (outline) setStroke(dp(2), Color.WHITE)
      }
      setOnClickListener { onTap() }
    }

  private fun buttonParams(height: Int) =
    LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, height)

  private fun LinearLayout.LayoutParams.withTop(margin: Int) = apply { topMargin = margin }

  private fun TextView.withTopMargin(margin: Int): TextView = apply {
    layoutParams = LinearLayout.LayoutParams(
      LinearLayout.LayoutParams.MATCH_PARENT,
      LinearLayout.LayoutParams.WRAP_CONTENT,
    ).apply { topMargin = margin }
  }

  companion object {
    private const val EXTRA_KEY = "com.vsolve.jobalerts.KEY"
    private const val EXTRA_TEST = "com.vsolve.jobalerts.TEST"
    private const val EXTRA_LABEL = "com.vsolve.jobalerts.LABEL"
    private const val EXTRA_ANSWERABLE = "com.vsolve.jobalerts.ANSWERABLE"
    private const val EXTRA_TITLE = "com.vsolve.jobalerts.TITLE"
    private const val EXTRA_BODY = "com.vsolve.jobalerts.BODY"
    private const val EXTRA_EXPIRES_AT = "com.vsolve.jobalerts.EXPIRES_AT"
    private const val EXTRA_OPEN_LINK = "com.vsolve.jobalerts.OPEN_LINK"
    private const val EXTRA_ACCEPT_LINK = "com.vsolve.jobalerts.ACCEPT_LINK"
    private const val EXTRA_DECLINE_LINK = "com.vsolve.jobalerts.DECLINE_LINK"

    private val NAVY = Color.parseColor("#00112E")
    private val ORANGE = Color.parseColor("#FE6C01")
    private val MUTED = Color.parseColor("#D6D3CE")

    private var current: WeakReference<IncomingJobActivity>? = null

    fun intent(context: Context, alert: JobAlert): Intent =
      Intent(context, IncomingJobActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
        .putExtra(EXTRA_KEY, alert.key)
        .putExtra(EXTRA_TEST, alert.isTest)
        .putExtra(EXTRA_LABEL, alert.label)
        .putExtra(EXTRA_ANSWERABLE, alert.answerable)
        .putExtra(EXTRA_TITLE, alert.title)
        .putExtra(EXTRA_BODY, alert.body)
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
