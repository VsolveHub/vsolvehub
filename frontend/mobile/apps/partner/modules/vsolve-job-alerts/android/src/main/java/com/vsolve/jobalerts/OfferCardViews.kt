package com.vsolve.jobalerts

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.Locale
import kotlin.math.ceil

/** How long an alert has left, from the moment its push landed (this phone's clock only). */
internal class CardClock(private val arrivedAt: Long, val expiresAt: Long) {
  fun left(now: Long): Long = (expiresAt - now).coerceAtLeast(0L)

  fun fraction(now: Long): Float =
    if (expiresAt <= arrivedAt) 0f else left(now).toFloat() / (expiresAt - arrivedAt).toFloat()

  /** 0:38, or 1h 58m for a quote request open for hours. */
  fun label(now: Long): String {
    val seconds = ceil(left(now) / 1000.0).toLong()
    return if (seconds >= 3600) {
      String.format(Locale.US, "%dh %02dm", seconds / 3600, (seconds % 3600) / 60)
    } else {
      String.format(Locale.US, "%d:%02d", seconds / 60, seconds % 60)
    }
  }
}

/** What each part of a card does when tapped. A null answer leaves that button off. */
internal class CardActions(
  val accept: (() -> Unit)?,
  val decline: (() -> Unit)?,
  /** The one button of a card with no answers ("I heard it", "Open"), and a tap on a floating card. */
  val open: (() -> Unit)?,
  val openLabel: String,
  val silence: () -> Unit,
)

/** What a card shows when the push carries no card of its own (and for the setup's test alert). */
internal data class PlainAlert(val label: String, val title: String, val body: String)

/** A drawn card and what keeps its countdowns moving. */
internal class BuiltCard(val view: View, private val tickers: List<(Long) -> Unit>, val buttons: View?) {
  fun tick(now: Long) = tickers.forEach { it(now) }
}

/**
 * The offer cards of the partner-offer-cards canvas, in plain Android views: one full-screen card
 * per kind of offer (over the lock screen) and the floating card (over other apps).
 *
 * Plain views on purpose: the card must be up in well under a second on a cold, locked phone,
 * before React Native could start. Everything it says comes from the push (`OfferCard`); nothing
 * from the app's signed-in data.
 */
internal class OfferCardViews(private val context: Context) {
  private val fonts = CardFonts.of(context)
  private val semi: Typeface = fonts.first
  private val bold: Typeface = fonts.second
  private val extra: Typeface = fonts.third
  private val tickers = mutableListOf<(Long) -> Unit>()

  // --- Full screen ---------------------------------------------------------------------------

  fun fullScreen(card: OfferCard?, plain: PlainAlert, clock: CardClock, actions: CardActions): BuiltCard {
    tickers.clear()
    val palette = if (card?.isNavy == true) Palette.NAVY else Palette.LIGHT
    val root = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(palette.background)
    }
    val body = column()
    val buttons = buttonRow(actions, palette, heightDp = 60, gapDp = 12)

    if (card?.kind == "instant") {
      val band = column().apply {
        setBackgroundColor(CardColors.INSTANT_BAND)
        setPadding(context.dp(20), context.dp(20), context.dp(20), context.dp(18))
      }
      band.addView(header(palette, CardColors.PEACH_SOFT, actions.silence))
      instantBand(band, card, clock)
      root.addView(band, matchWrap())
      root.addView(View(context).apply { setBackgroundColor(CardColors.PEACH_SOFT) }, LinearLayout.LayoutParams(-1, context.dp(1)))
      body.setPadding(context.dp(20), context.dp(4), context.dp(20), 0)
      root.addView(scroll(body), LinearLayout.LayoutParams(-1, 0, 1f))
      buttons?.let {
        root.addView(it, matchWrap().withMargins(context.dp(20), context.dp(12), context.dp(20), context.dp(24)))
      }
      fitSystemBars(root, band)
    } else {
      root.setPadding(context.dp(20), context.dp(20), context.dp(20), context.dp(24))
      root.addView(header(palette, palette.bellBorder, actions.silence))
      root.addView(scroll(body), LinearLayout.LayoutParams(-1, 0, 1f))
      buttons?.let { root.addView(it, matchWrap().withMargins(0, context.dp(12), 0, 0)) }
      fitSystemBars(root, root)
    }

    when (card?.kind) {
      "visit" -> visitBody(body, card, clock, palette)
      "enquiry" -> enquiryBody(body, card, clock, palette)
      "job" -> moneyAndRingBody(body, card, clock, palette, CardColors.ORANGE_TEXT, CardColors.ORANGE_SOFT)
      "crew" -> moneyAndRingBody(body, card, clock, palette, CardColors.GREEN, CardColors.GREEN_SOFT)
      "instant" -> instantBody(body, card, palette)
      "ride" -> rideBody(body, card, clock, palette, parcel = false)
      "parcel" -> rideBody(body, card, clock, palette, parcel = true)
      "rental" -> rentalBody(body, card, clock, palette)
      "outstation" -> outstationBody(body, card, clock, palette)
      else -> plainBody(body, plain, clock, palette)
    }
    return BuiltCard(root, tickers.toList(), buttons)
  }

  private fun visitBody(body: LinearLayout, card: OfferCard, clock: CardClock, palette: Palette) {
    val hero = column().apply { gravity = Gravity.CENTER_HORIZONTAL }
    hero.addView(chip(card.chip, CardColors.ORANGE_TEXT, CardColors.ORANGE_SOFT), wrap())
    hero.addView(ring(clock, 104), wrap().withMargins(0, context.dp(12), 0, 0))
    if (card.amountLabel.isNotBlank()) {
      hero.addView(text(card.amountLabel, 15f, palette.muted, semi), wrap().withMargins(0, context.dp(12), 0, 0))
    }
    if (card.amount.isNotBlank()) hero.addView(text(card.amount, 48f, palette.text, extra).centered(), wrap())
    body.addView(hero, matchWrap().withMargins(0, context.dp(12), 0, 0))
    addRows(body, card.rows, palette)
    addTags(body, card.tags, palette)
  }

  private fun enquiryBody(body: LinearLayout, card: OfferCard, clock: CardClock, palette: Palette) {
    val top = row()
    top.addView(chip(card.chip, CardColors.BLUE, CardColors.NAVY_SOFT), wrap())
    top.addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
    top.addView(icon("clock", CardColors.RED, 20), LinearLayout.LayoutParams(context.dp(20), context.dp(20)))
    val timer = text("", 17f, CardColors.RED, extra)
    tickers.add { now -> timer.text = clock.label(now) }
    top.addView(timer, wrap().withMargins(context.dp(6), 0, 0, 0))
    body.addView(top, matchWrap().withMargins(0, context.dp(12), 0, 0))
    if (card.title.isNotBlank()) {
      body.addView(text(card.title, 30f, palette.text, extra), matchWrap().withMargins(0, context.dp(18), 0, 0))
    }
    if (card.highlight.isNotBlank()) {
      val block = column().apply {
        background = rounded(CardColors.NAVY, 20)
        setPadding(context.dp(18), context.dp(16), context.dp(18), context.dp(16))
      }
      if (card.highlightLabel.isNotBlank()) block.addView(text(card.highlightLabel, 13f, CardColors.NAVY_MUTED, bold))
      block.addView(text(card.highlight, 30f, Color.WHITE, extra), matchWrap().withMargins(0, context.dp(2), 0, 0))
      body.addView(block, matchWrap().withMargins(0, context.dp(16), 0, 0))
    }
    addRows(body, card.rows, palette)
    addTags(body, card.tags, palette)
  }

  /** A booked job and a crew request: the money and its note beside the ring, then the lines. */
  private fun moneyAndRingBody(
    body: LinearLayout,
    card: OfferCard,
    clock: CardClock,
    palette: Palette,
    chipText: Int,
    chipFill: Int,
  ) {
    val top = row()
    val left = column()
    left.addView(chip(card.chip, chipText, chipFill), wrap())
    if (card.amount.isNotBlank()) {
      left.addView(text(card.amount, 48f, palette.text, extra), wrap().withMargins(0, context.dp(8), 0, 0))
    }
    if (card.amountNote.isNotBlank()) {
      left.addView(text(card.amountNote, 14f, palette.muted, semi), wrap().withMargins(0, context.dp(8), 0, 0))
    }
    top.addView(left, LinearLayout.LayoutParams(0, -2, 1f))
    top.addView(ring(clock, 88), wrap().withMargins(context.dp(16), 0, 0, 0))
    body.addView(top, matchWrap().withMargins(0, context.dp(12), 0, 0))
    addLines(body, card.lines, palette)
    addRows(body, card.rows, palette)
    if (card.ready.isNotBlank()) {
      val ready = row()
      ready.addView(icon("check", CardColors.GREEN, 22), LinearLayout.LayoutParams(context.dp(22), context.dp(22)))
      ready.addView(text(card.ready, 15f, CardColors.GREEN_TEXT, bold), LinearLayout.LayoutParams(0, -2, 1f).withMargins(context.dp(8), 0, 0, 0))
      body.addView(ready, matchWrap().withMargins(0, context.dp(14), 0, 0))
    }
  }

  private fun instantBand(band: LinearLayout, card: OfferCard, clock: CardClock) {
    val label = row()
    label.addView(CardIcons.drawable("bolt", CardColors.ORANGE_TEXT, fill = CardColors.ORANGE, strokeWidth = 1.5f).asImage(22), LinearLayout.LayoutParams(context.dp(22), context.dp(22)))
    label.addView(text(card.chip, 14f, CardColors.INSTANT_TEXT, extra, letterSpacing = 0.08f), wrap().withMargins(context.dp(8), 0, 0, 0))
    band.addView(label, matchWrap().withMargins(0, context.dp(14), 0, 0))
    val money = row().apply { gravity = Gravity.BOTTOM }
    money.addView(text(card.amount, 52f, CardColors.NAVY, extra), LinearLayout.LayoutParams(0, -2, 1f))
    val timer = text("", 36f, CardColors.RED, extra)
    tickers.add { now -> timer.text = clock.label(now) }
    money.addView(timer, wrap())
    band.addView(money, matchWrap().withMargins(0, context.dp(14), 0, 0))
    val bar = BarView(context, CardColors.ORANGE_SOFT, CardColors.RED, round = true)
    tickers.add { now -> bar.fraction = clock.fraction(now) }
    band.addView(bar, LinearLayout.LayoutParams(-1, context.dp(8)).withMargins(0, context.dp(14), 0, 0))
  }

  private fun instantBody(body: LinearLayout, card: OfferCard, palette: Palette) {
    if (card.title.isNotBlank()) {
      body.addView(text(card.title, 28f, palette.text, extra), matchWrap().withMargins(0, context.dp(18), 0, 0))
    }
    addRows(body, card.rows, palette)
  }

  /** A navy card's first line: what kind of trip, and the time left in a red pill. */
  private fun navyTop(body: LinearLayout, label: String, clock: CardClock) {
    val top = row()
    top.addView(text(label, 14f, CardColors.PEACH, extra, letterSpacing = 0.08f), LinearLayout.LayoutParams(0, -2, 1f))
    top.addView(timerPill(clock, CardColors.RED), wrap().withMargins(context.dp(12), 0, 0, 0))
    body.addView(top, matchWrap().withMargins(0, context.dp(12), 0, 0))
  }

  private fun rideBody(body: LinearLayout, card: OfferCard, clock: CardClock, palette: Palette, parcel: Boolean) {
    if (parcel) {
      val band = row().apply {
        background = rounded(CardColors.ORANGE, 16)
        setPadding(context.dp(14), context.dp(10), context.dp(14), context.dp(10))
      }
      band.addView(icon("box", CardColors.NAVY, 22), LinearLayout.LayoutParams(context.dp(22), context.dp(22)))
      band.addView(text(card.chip, 15f, CardColors.NAVY, extra, letterSpacing = 0.06f), LinearLayout.LayoutParams(0, -2, 1f).withMargins(context.dp(8), 0, 0, 0))
      band.addView(timerPill(clock, CardColors.NAVY), wrap().withMargins(context.dp(12), 0, 0, 0))
      body.addView(band, matchWrap().withMargins(0, context.dp(12), 0, 0))
    } else {
      navyTop(body, card.chip, clock)
    }
    val hero = column().apply { gravity = Gravity.CENTER_HORIZONTAL }
    if (card.vehicle.isNotBlank()) {
      hero.addView(
        text(card.vehicle, 13f, Color.WHITE, extra, letterSpacing = 0.06f).apply {
          background = rounded(CardColors.NAVY_CARD, 999, strokeColor = CardColors.NAVY_LINE)
          setPadding(context.dp(14), context.dp(6), context.dp(14), context.dp(6))
        },
        wrap(),
      )
    }
    hero.addView(text(card.amount, 64f, palette.text, extra).centered(), wrap().withMargins(0, context.dp(8), 0, 0))
    if (card.amountNote.isNotBlank()) {
      val noteColor = if (parcel) CardColors.PEACH_SOFT else CardColors.NAVY_MUTED
      hero.addView(text(card.amountNote, 15f, noteColor, semi).centered(), wrap().withMargins(0, context.dp(8), 0, 0))
    }
    body.addView(hero, matchWrap().withMargins(0, context.dp(if (parcel) 24 else 28), 0, 0))
    addRows(body, card.rows, palette)
  }

  private fun rentalBody(body: LinearLayout, card: OfferCard, clock: CardClock, palette: Palette) {
    navyTop(body, card.chip, clock)
    val block = column().apply {
      background = rounded(Color.WHITE, 20)
      setPadding(context.dp(18), context.dp(18), context.dp(18), context.dp(18))
    }
    if (card.highlight.isNotBlank()) block.addView(text(card.highlight, 36f, CardColors.NAVY, extra))
    block.addView(divider(CardColors.LINE), LinearLayout.LayoutParams(-1, context.dp(1)).withMargins(0, context.dp(10), 0, 0))
    block.addView(text(card.amount, 32f, CardColors.NAVY, extra), matchWrap().withMargins(0, context.dp(10), 0, 0))
    body.addView(block, matchWrap().withMargins(0, context.dp(20), 0, 0))
    addRows(body, card.rows, palette)
  }

  private fun outstationBody(body: LinearLayout, card: OfferCard, clock: CardClock, palette: Palette) {
    navyTop(body, card.chip, clock)
    val block = column().apply {
      background = rounded(CardColors.NAVY_CARD, 20, strokeColor = CardColors.NAVY_LINE)
      setPadding(context.dp(18), context.dp(18), context.dp(18), context.dp(18))
    }
    if (card.routeFrom.isNotBlank() && card.routeTo.isNotBlank()) {
      val route = FlowRow(context, context.dp(10), context.dp(4))
      route.addView(text(card.routeFrom, 24f, Color.WHITE, extra))
      route.addView(CardIcons.drawable("arrow", CardColors.ORANGE, strokeWidth = 2.4f).asImage(26), ViewGroup.LayoutParams(context.dp(26), context.dp(26)))
      route.addView(text(card.routeTo, 24f, Color.WHITE, extra))
      block.addView(route, matchWrap())
    } else if (card.highlight.isNotBlank()) {
      block.addView(text(card.highlight, 24f, Color.WHITE, extra))
    }
    if (card.highlightSub.isNotBlank()) {
      block.addView(text(card.highlightSub, 15f, CardColors.NAVY_MUTED, semi), matchWrap().withMargins(0, context.dp(8), 0, 0))
    }
    block.addView(divider(CardColors.NAVY_LINE), LinearLayout.LayoutParams(-1, context.dp(1)).withMargins(0, context.dp(10), 0, 0))
    block.addView(text(card.amount, 34f, Color.WHITE, extra), matchWrap().withMargins(0, context.dp(10), 0, 0))
    body.addView(block, matchWrap().withMargins(0, context.dp(20), 0, 0))
    addRows(body, card.rows, palette)
  }

  /** No card on the push (an older server, the setup's test): the push's own words. */
  private fun plainBody(body: LinearLayout, plain: PlainAlert, clock: CardClock, palette: Palette) {
    body.addView(
      chip(plain.label.uppercase(Locale.ROOT), CardColors.ORANGE_TEXT, CardColors.ORANGE_SOFT),
      wrap().withMargins(0, context.dp(12), 0, 0),
    )
    if (plain.title.isNotBlank()) {
      body.addView(text(plain.title, 28f, palette.text, extra), matchWrap().withMargins(0, context.dp(18), 0, 0))
    }
    if (plain.body.isNotBlank()) {
      body.addView(text(plain.body, 17f, palette.muted, semi), matchWrap().withMargins(0, context.dp(10), 0, 0))
    }
    val timer = text("", 22f, CardColors.RED, extra)
    tickers.add { now -> timer.text = clock.label(now) }
    body.addView(timer, matchWrap().withMargins(0, context.dp(20), 0, 0))
  }

  // --- Floating card -------------------------------------------------------------------------

  /** The card over other apps: about a third of the screen, at the bottom (`gen.py` on the canvas). */
  fun floating(card: OfferCard?, plain: PlainAlert, clock: CardClock, actions: CardActions): BuiltCard {
    tickers.clear()
    val navy = card?.isNavy == true
    val cardColor = if (navy) CardColors.NAVY else Color.WHITE
    val textColor = if (navy) Color.WHITE else CardColors.NAVY
    val muted = if (navy) CardColors.NAVY_MUTED else CardColors.MUTED
    val palette = if (navy) Palette.NAVY else Palette.LIGHT

    val outer = FrameLayout(context).apply {
      clipToPadding = false
      setPadding(context.dp(12), context.dp(16), context.dp(12), context.dp(16))
    }
    val shell = column().apply {
      background = rounded(cardColor, 24)
      clipToOutline = true
      elevation = context.dpf(16f)
    }
    val bar = BarView(context, if (navy) CardColors.NAVY_CARD else CardColors.SOFT, if (navy) CardColors.ORANGE else CardColors.RED, round = false)
    tickers.add { now -> bar.fraction = clock.fraction(now) }
    shell.addView(bar, LinearLayout.LayoutParams(-1, context.dp(6)))

    val content = column().apply { setPadding(context.dp(18), context.dp(14), context.dp(18), context.dp(18)) }
    val top = row()
    val (chipText, chipFill) = floatingChipColors(card?.kind)
    val chipLabel = card?.let { it.chipShort.ifBlank { it.chip } } ?: plain.label.uppercase(Locale.ROOT)
    // The chip is as wide as its words (the canvas); the space beside it takes the rest, so with
    // large text a long chip wraps inside that space instead of pushing the timer off the card.
    val chipSpace = FrameLayout(context)
    chipSpace.addView(chip(chipLabel, chipText, chipFill), FrameLayout.LayoutParams(-2, -2, Gravity.START or Gravity.CENTER_VERTICAL))
    top.addView(chipSpace, LinearLayout.LayoutParams(0, -2, 1f).apply { gravity = Gravity.CENTER_VERTICAL })
    val timer = text("", 20f, if (navy) Color.WHITE else CardColors.RED, extra)
    tickers.add { now -> timer.text = clock.label(now) }
    top.addView(timer, wrap().withMargins(context.dp(8), 0, context.dp(4), 0))
    top.addView(bell(Color.TRANSPARENT, Color.TRANSPARENT, muted, 22, actions.silence), LinearLayout.LayoutParams(context.dp(44), context.dp(44)))
    content.addView(top, matchWrap())

    val headline = card?.headline ?: plain.title
    if (headline.isNotBlank()) {
      val size = if (card == null || card.amount.isBlank()) 28f else 36f
      content.addView(text(headline, size, textColor, extra), matchWrap().withMargins(0, context.dp(10), 0, 0))
    }
    val facts = card?.compact.orEmpty()
    if (facts.isNotEmpty()) {
      val list = column()
      facts.forEachIndexed { index, fact ->
        val line = row()
        val mark = icon(fact.icon, if (CardIcons.isMark(fact.icon)) textColor else muted, 20)
        line.addView(mark, LinearLayout.LayoutParams(context.dp(20), context.dp(20)))
        line.addView(text(fact.text, 16f, textColor, semi), LinearLayout.LayoutParams(0, -2, 1f).withMargins(context.dp(8), 0, 0, 0))
        list.addView(line, matchWrap().withMargins(0, if (index == 0) 0 else context.dp(6), 0, 0))
      }
      content.addView(list, matchWrap().withMargins(0, context.dp(10), 0, 0))
    } else if (card == null && plain.body.isNotBlank()) {
      content.addView(text(plain.body, 16f, textColor, semi), matchWrap().withMargins(0, context.dp(10), 0, 0))
    }
    val buttons = buttonRow(actions, palette, heightDp = 56, gapDp = 10)
    buttons?.let { content.addView(it, matchWrap().withMargins(0, context.dp(16), 0, 0)) }
    actions.open?.let { open ->
      content.isClickable = true
      content.setOnClickListener { open() }
      content.contentDescription = listOf(chipLabel, headline).filter { it.isNotBlank() }.joinToString(", ")
    }
    shell.addView(content, matchWrap())
    outer.addView(shell, FrameLayout.LayoutParams(-1, -2))
    return BuiltCard(outer, tickers.toList(), buttons)
  }

  private fun floatingChipColors(kind: String?): Pair<Int, Int> = when (kind) {
    "enquiry" -> CardColors.BLUE to CardColors.NAVY_SOFT
    "crew" -> CardColors.GREEN to CardColors.GREEN_SOFT
    "instant", "parcel" -> CardColors.NAVY to CardColors.ORANGE
    "ride", "rental", "outstation" -> CardColors.NAVY to CardColors.PEACH
    else -> CardColors.ORANGE_TEXT to CardColors.ORANGE_SOFT
  }

  // --- Parts ---------------------------------------------------------------------------------

  private fun header(palette: Palette, bellBorder: Int, onSilence: () -> Unit): View {
    val header = row()
    header.addView(View(context).apply { background = rounded(CardColors.ORANGE, 999) }, LinearLayout.LayoutParams(context.dp(10), context.dp(10)))
    header.addView(text("VSolve Partner", 13f, palette.muted, bold), LinearLayout.LayoutParams(0, -2, 1f).withMargins(context.dp(8), 0, 0, 0))
    header.addView(bell(palette.bellFill, bellBorder, palette.bell, 20, onSilence), LinearLayout.LayoutParams(context.dp(44), context.dp(44)))
    return header
  }

  /** Silences the ring; the card stays until it is answered or its time runs out. */
  private fun bell(fill: Int, border: Int, color: Int, iconDp: Int, onSilence: () -> Unit): View {
    val button = FrameLayout(context).apply {
      background = ripple(rounded(fill, 999, strokeColor = border.takeIf { it != Color.TRANSPARENT }, strokeDp = 1))
      isClickable = true
      contentDescription = "Silence the ring"
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
    }
    button.addView(icon("bell_off", color, iconDp), FrameLayout.LayoutParams(context.dp(iconDp), context.dp(iconDp), Gravity.CENTER))
    button.setOnClickListener {
      onSilence()
      it.alpha = 0.4f
      it.isEnabled = false
    }
    return button
  }

  private fun buttonRow(actions: CardActions, palette: Palette, heightDp: Int, gapDp: Int): LinearLayout? {
    val accept = actions.accept
    val decline = actions.decline
    val row = row()
    if (accept != null && decline != null) {
      row.addView(
        button("Decline", Color.TRANSPARENT, palette.declineText, bold, palette.declineBorder, decline),
        LinearLayout.LayoutParams(0, context.dp(heightDp), 1f),
      )
      row.addView(
        button("Accept", CardColors.ORANGE, CardColors.NAVY, extra, null, accept),
        LinearLayout.LayoutParams(0, context.dp(heightDp), 1.6f).withMargins(context.dp(gapDp), 0, 0, 0),
      )
      return row
    }
    val open = actions.open ?: return null
    row.addView(
      button(actions.openLabel, CardColors.ORANGE, CardColors.NAVY, extra, null, open),
      LinearLayout.LayoutParams(0, context.dp(heightDp), 1f),
    )
    return row
  }

  private fun button(label: String, fill: Int, textColor: Int, face: Typeface, border: Int?, onTap: () -> Unit): TextView =
    text(label, 17f, textColor, face).apply {
      gravity = Gravity.CENTER
      maxLines = 2
      background = ripple(rounded(fill, 16, strokeColor = border, strokeDp = 2))
      isClickable = true
      isFocusable = true
      contentDescription = label
      setOnClickListener { onTap() }
    }

  private fun timerPill(clock: CardClock, fill: Int): TextView {
    val pill = text("", 22f, Color.WHITE, extra).apply {
      background = rounded(fill, 999)
      setPadding(context.dp(14), context.dp(4), context.dp(14), context.dp(4))
    }
    tickers.add { now -> pill.text = clock.label(now) }
    return pill
  }

  private fun ring(clock: CardClock, sizeDp: Int): RingView {
    val ring = RingView(context, extra, sizeDp)
    tickers.add { now -> ring.update(clock.fraction(now), clock.label(now)) }
    return ring
  }

  private fun chip(label: String, textColor: Int, fill: Int): TextView =
    text(label, 13f, textColor, extra, letterSpacing = 0.08f).apply {
      background = rounded(fill, 999)
      setPadding(context.dp(12), context.dp(6), context.dp(12), context.dp(6))
    }

  private fun addRows(body: LinearLayout, rows: List<OfferCard.Row>, palette: Palette) {
    if (rows.isEmpty()) return
    val card = column().apply {
      background = rounded(palette.card, 20, strokeColor = palette.cardLine, strokeDp = 1)
      setPadding(context.dp(16), context.dp(2), context.dp(16), context.dp(2))
    }
    rows.forEachIndexed { index, item ->
      if (index > 0) card.addView(divider(palette.separator), LinearLayout.LayoutParams(-1, context.dp(1)))
      val line = row().apply {
        gravity = Gravity.TOP
        setPadding(0, context.dp(13), 0, context.dp(13))
      }
      val mark = icon(item.icon, if (CardIcons.isMark(item.icon)) palette.text else palette.icon, 22)
      line.addView(mark, LinearLayout.LayoutParams(context.dp(22), context.dp(22)))
      val words = column()
      words.addView(text(item.text, 17f, palette.text, bold), matchWrap())
      if (item.sub.isNotBlank()) {
        words.addView(text(item.sub, 14f, palette.muted, semi), matchWrap().withMargins(0, context.dp(2), 0, 0))
      }
      line.addView(words, LinearLayout.LayoutParams(0, -2, 1f).withMargins(context.dp(12), 0, 0, 0))
      card.addView(line, matchWrap())
    }
    body.addView(card, matchWrap().withMargins(0, context.dp(16), 0, 0))
  }

  private fun addLines(body: LinearLayout, lines: List<OfferCard.Line>, palette: Palette) {
    if (lines.isEmpty()) return
    val card = column().apply {
      background = rounded(palette.card, 20, strokeColor = palette.cardLine, strokeDp = 1)
      setPadding(context.dp(16), context.dp(2), context.dp(16), context.dp(2))
    }
    lines.forEachIndexed { index, item ->
      if (index > 0) card.addView(divider(palette.separator), LinearLayout.LayoutParams(-1, context.dp(1)))
      val line = row().apply { setPadding(0, context.dp(13), 0, context.dp(13)) }
      line.addView(text(item.text, 17f, palette.text, bold), LinearLayout.LayoutParams(0, -2, 1f))
      if (item.value.isNotBlank()) {
        line.addView(text(item.value, 16f, palette.muted, bold), wrap().withMargins(context.dp(12), 0, 0, 0))
      }
      card.addView(line, matchWrap())
    }
    body.addView(card, matchWrap().withMargins(0, context.dp(16), 0, 0))
  }

  private fun addTags(body: LinearLayout, tags: List<String>, palette: Palette) {
    if (tags.isEmpty()) return
    val flow = FlowRow(context, context.dp(8), context.dp(8))
    for (tag in tags) {
      flow.addView(
        text(tag, 15f, palette.text, semi).apply {
          background = rounded(palette.card, 999, strokeColor = palette.cardLine, strokeDp = 1)
          setPadding(context.dp(12), context.dp(6), context.dp(12), context.dp(6))
        },
      )
    }
    body.addView(flow, matchWrap().withMargins(0, context.dp(14), 0, 0))
  }

  // --- Small helpers -------------------------------------------------------------------------

  /**
   * Text in the app's font. Body sizes follow the phone's text-size setting; the big figures
   * (28 and up) do not, so a large-text phone never breaks "₹1,450" across two lines.
   */
  private fun text(value: String, size: Float, color: Int, face: Typeface, letterSpacing: Float = 0f): TextView =
    TextView(context).apply {
      text = value
      setTextColor(color)
      typeface = face
      setTextSize(if (size >= 28f) TypedValue.COMPLEX_UNIT_DIP else TypedValue.COMPLEX_UNIT_SP, size)
      this.letterSpacing = letterSpacing
      if (size >= 28f) includeFontPadding = false
    }

  private fun TextView.centered(): TextView = apply { gravity = Gravity.CENTER_HORIZONTAL }

  private fun icon(name: String, color: Int, sizeDp: Int): ImageView = CardIcons.drawable(name, color).asImage(sizeDp)

  private fun Drawable.asImage(sizeDp: Int): ImageView = ImageView(context).also { image ->
    image.setImageDrawable(this)
    image.minimumWidth = context.dp(sizeDp)
    image.minimumHeight = context.dp(sizeDp)
    image.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  private fun column(): LinearLayout = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }

  private fun row(): LinearLayout = LinearLayout(context).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
  }

  private fun divider(color: Int): View = View(context).apply { setBackgroundColor(color) }

  private fun scroll(body: View): ScrollView = ScrollView(context).apply {
    isFillViewport = true
    isVerticalScrollBarEnabled = false
    overScrollMode = View.OVER_SCROLL_NEVER
    addView(body, FrameLayout.LayoutParams(-1, -2))
  }

  private fun rounded(fill: Int, radiusDp: Int, strokeColor: Int? = null, strokeDp: Int = 1): GradientDrawable =
    GradientDrawable().apply {
      shape = GradientDrawable.RECTANGLE
      cornerRadius = context.dpf(radiusDp.toFloat())
      setColor(fill)
      if (strokeColor != null) setStroke(context.dp(strokeDp), strokeColor)
    }

  private fun ripple(content: Drawable): Drawable =
    RippleDrawable(ColorStateList.valueOf(Color.argb(40, 0, 17, 46)), content, null)

  private fun matchWrap() = LinearLayout.LayoutParams(-1, -2)

  private fun wrap() = LinearLayout.LayoutParams(-2, -2)

  private fun LinearLayout.LayoutParams.withMargins(left: Int, top: Int, right: Int, bottom: Int) =
    apply { setMargins(left, top, right, bottom) }

  /**
   * Keeps the card clear of the status and navigation bars on a phone that draws edge to edge
   * (Android 15 and later always do). `top` is the view whose top padding takes the status bar.
   */
  @Suppress("DEPRECATION")
  private fun fitSystemBars(root: View, top: View) {
    val baseTop = top.paddingTop
    val baseBottom = root.paddingBottom
    root.setOnApplyWindowInsetsListener { _, insets ->
      top.setPadding(top.paddingLeft, baseTop + insets.systemWindowInsetTop, top.paddingRight, top.paddingBottom)
      root.setPadding(root.paddingLeft, root.paddingTop, root.paddingRight, baseBottom + insets.systemWindowInsetBottom)
      insets
    }
  }
}

/** A countdown bar: the time left as a filled share of the track. */
internal class BarView(context: Context, private val track: Int, private val fill: Int, private val round: Boolean) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

  var fraction: Float = 1f
    set(value) {
      field = value.coerceIn(0f, 1f)
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    val radius = if (round) height / 2f else 0f
    paint.color = track
    canvas.drawRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), radius, radius, paint)
    if (fraction > 0f) {
      paint.color = fill
      canvas.drawRoundRect(RectF(0f, 0f, width * fraction, height.toFloat()), radius, radius, paint)
    }
  }
}
