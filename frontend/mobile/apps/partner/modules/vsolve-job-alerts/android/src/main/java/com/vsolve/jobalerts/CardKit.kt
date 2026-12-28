package com.vsolve.jobalerts

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.PathParser
import kotlin.math.max
import kotlin.math.min

/** The app's colours, as `@vsolve/mobile-ui` names them. */
internal object CardColors {
  val NAVY = Color.parseColor("#00112E")
  val NAVY_CARD = Color.parseColor("#001A4E")
  val NAVY_LINE = Color.parseColor("#2551A3")
  val NAVY_MUTED = Color.parseColor("#B0C2E8")
  val NAVY_SOFT = Color.parseColor("#D9E2F5")
  val ORANGE = Color.parseColor("#F87000")
  val ORANGE_SOFT = Color.parseColor("#FFE3D1")
  val ORANGE_TEXT = Color.parseColor("#A94900")
  val PEACH = Color.parseColor("#FF9E63")
  val PEACH_SOFT = Color.parseColor("#FFC4A0")
  val CREAM = Color.parseColor("#FAF8F5")
  val INSTANT_BAND = Color.parseColor("#FFF4EC")
  val INSTANT_TEXT = Color.parseColor("#8A3A00")
  val LINE = Color.parseColor("#E7E2DA")
  val SOFT = Color.parseColor("#F4F1EC")
  val MUTED = Color.parseColor("#5F584D")
  val TEXT_2 = Color.parseColor("#453F37")
  val RED = Color.parseColor("#B3261E")
  val GREEN = Color.parseColor("#0E7C3A")
  val GREEN_TEXT = Color.parseColor("#0A5C2B")
  val GREEN_SOFT = Color.parseColor("#E8F6ED")
  val GREEN_DOT = Color.parseColor("#22C55E")
  val BLUE = Color.parseColor("#0F3A87")
  val DECLINE_ON_NAVY = Color.parseColor("#7D9AD6")
}

/** One card's colours: cream for home services, navy for rides (the canvas's two themes). */
internal data class Palette(
  val background: Int,
  val text: Int,
  val muted: Int,
  val card: Int,
  val cardLine: Int,
  val separator: Int,
  val icon: Int,
  val bellBorder: Int,
  val bellFill: Int,
  val bell: Int,
  val declineBorder: Int,
  val declineText: Int,
) {
  companion object {
    val LIGHT = Palette(
      background = CardColors.CREAM,
      text = CardColors.NAVY,
      muted = CardColors.MUTED,
      card = Color.WHITE,
      cardLine = CardColors.LINE,
      separator = CardColors.SOFT,
      icon = CardColors.MUTED,
      bellBorder = CardColors.LINE,
      bellFill = Color.WHITE,
      bell = CardColors.TEXT_2,
      declineBorder = CardColors.NAVY,
      declineText = CardColors.NAVY,
    )
    val NAVY = Palette(
      background = CardColors.NAVY,
      text = Color.WHITE,
      muted = CardColors.NAVY_MUTED,
      card = CardColors.NAVY_CARD,
      cardLine = CardColors.NAVY_CARD,
      separator = CardColors.NAVY_LINE,
      icon = CardColors.NAVY_MUTED,
      bellBorder = CardColors.NAVY_LINE,
      bellFill = Color.TRANSPARENT,
      bell = CardColors.NAVY_SOFT,
      declineBorder = CardColors.DECLINE_ON_NAVY,
      declineText = Color.WHITE,
    )
  }
}

/** Plus Jakarta Sans, the app's font, bundled with this module (`res/font`). */
internal object CardFonts {
  @Volatile private var loaded: Triple<Typeface, Typeface, Typeface>? = null

  /** 600, 700 and 800. A phone that cannot load them gets the system's bold. */
  fun of(context: Context): Triple<Typeface, Typeface, Typeface> {
    loaded?.let { return it }
    val fonts = try {
      Triple(
        ResourcesCompat.getFont(context, R.font.jobalert_jakarta_600) ?: Typeface.DEFAULT_BOLD,
        ResourcesCompat.getFont(context, R.font.jobalert_jakarta_700) ?: Typeface.DEFAULT_BOLD,
        ResourcesCompat.getFont(context, R.font.jobalert_jakarta_800) ?: Typeface.DEFAULT_BOLD,
      )
    } catch (_: Exception) {
      Triple(Typeface.DEFAULT_BOLD, Typeface.DEFAULT_BOLD, Typeface.DEFAULT_BOLD)
    }
    loaded = fonts
    return fonts
  }
}

/**
 * The canvas's icons (Lucide shapes, 24 × 24, stroke 2, round ends), drawn from the same path
 * data the designs use, so the cards need no image files.
 */
internal object CardIcons {
  private fun circle(cx: Float, cy: Float, r: Float) =
    "M${cx - r} ${cy}a$r $r 0 1 0 ${2 * r} 0a$r $r 0 1 0 ${-2 * r} 0"

  private val SHAPES: Map<String, List<String>> = mapOf(
    "pin" to listOf("M12 22s7-6.3 7-12a7 7 0 0 0-14 0c0 5.7 7 12 7 12z", circle(12f, 10f, 2.5f)),
    "cal" to listOf(
      "M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
      "M16 2v4", "M8 2v4", "M3 10h18",
    ),
    "doc" to listOf(
      "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M8 13h8", "M8 17h5",
    ),
    "tool" to listOf("M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"),
    "clock" to listOf(circle(12f, 12f, 9f), "M12 7v5l3 2"),
    "check" to listOf(circle(12f, 12f, 9f), "M8 12.5l2.5 2.5L16 9.5"),
    "users" to listOf(
      circle(9f, 8f, 3.5f), "M2.5 20a6.5 6.5 0 0 1 13 0", "M16 4.5a3.5 3.5 0 0 1 0 7", "M18 14a6 6 0 0 1 3.5 6",
    ),
    "rupee" to listOf("M6 4h12", "M6 9h12", "M14 4a5 5 0 0 1 0 10H6l8 6"),
    "route" to listOf(
      circle(6f, 19f, 2.5f), circle(18f, 5f, 2.5f), "M8.5 19H16a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h7.5",
    ),
    "bell_off" to listOf(
      "M13.7 21a2 2 0 0 1-3.4 0", "M18.6 13A17.9 17.9 0 0 1 18 8", "M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14",
      "M18 8a6 6 0 0 0-9.3-5", "M2 2l20 20",
    ),
    "bolt" to listOf("M13 2L4 14h7l-1 8 9-12h-7z"),
    "box" to listOf("M21 8l-9-5-9 5v8l9 5 9-5z", "M3 8l9 5 9-5", "M12 13v8"),
    "arrow" to listOf("M4 12h16", "M14 6l6 6-6 6"),
  )

  private val parsed = HashMap<String, List<Path>>()

  @Synchronized
  private fun paths(name: String): List<Path> = parsed.getOrPut(name) {
    SHAPES[name].orEmpty().mapNotNull { data ->
      try {
        PathParser.createPathFromPathData(data)
      } catch (_: Exception) {
        null
      }
    }
  }

  /** Whether `name` is drawn as a mark (the green pickup dot, the drop square) rather than a line icon. */
  fun isMark(name: String): Boolean = name == "pickup" || name == "drop" || name == "dot" || name == "square"

  fun drawable(name: String, color: Int, fill: Int? = null, strokeWidth: Float = 2f): Drawable = when (name) {
    "pickup", "dot" -> MarkDrawable(CardColors.GREEN_DOT, round = true)
    "drop", "square" -> MarkDrawable(color, round = false)
    else -> PathDrawable(paths(if (SHAPES.containsKey(name)) name else "pin"), color, fill, strokeWidth)
  }

  private class PathDrawable(
    private val paths: List<Path>,
    private val stroke: Int,
    private val fill: Int?,
    private val strokeWidth: Float,
  ) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }

    override fun draw(canvas: Canvas) {
      val box = bounds
      val scale = min(box.width(), box.height()) / 24f
      canvas.save()
      canvas.translate(box.left + (box.width() - 24f * scale) / 2f, box.top + (box.height() - 24f * scale) / 2f)
      canvas.scale(scale, scale)
      for (path in paths) {
        if (fill != null) {
          paint.style = Paint.Style.FILL
          paint.color = fill
          canvas.drawPath(path, paint)
        }
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = strokeWidth
        paint.color = stroke
        canvas.drawPath(path, paint)
      }
      canvas.restore()
    }

    override fun setAlpha(alpha: Int) {
      paint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
      paint.colorFilter = colorFilter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
  }

  /** A 12-unit dot or square in the middle of the icon box: the pickup and drop marks. */
  private class MarkDrawable(private val color: Int, private val round: Boolean) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }

    override fun draw(canvas: Canvas) {
      val box = bounds
      val side = min(box.width(), box.height()) * 12f / 22f
      val left = box.exactCenterX() - side / 2f
      val top = box.exactCenterY() - side / 2f
      paint.color = color
      if (round) {
        canvas.drawOval(RectF(left, top, left + side, top + side), paint)
      } else {
        canvas.drawRect(left, top, left + side, top + side, paint)
      }
    }

    override fun setAlpha(alpha: Int) {
      paint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
      paint.colorFilter = colorFilter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
  }
}

/** The countdown ring of the visit, job and crew cards: the time left, in red, inside a closing ring. */
internal class RingView(context: Context, private val font: Typeface, private val sizeDp: Int) : View(context) {
  private val density = context.resources.displayMetrics.density
  private val stroke = 8f * density
  private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = stroke
    color = CardColors.LINE
  }
  private val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = stroke
    strokeCap = Paint.Cap.ROUND
    color = CardColors.RED
  }
  private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = CardColors.RED
    typeface = font
    textAlign = Paint.Align.CENTER
    textSize = (if (sizeDp >= 100) 26f else 22f) * density
  }
  private var fraction = 1f
  private var text = ""

  fun update(fractionLeft: Float, time: String) {
    fraction = fractionLeft.coerceIn(0f, 1f)
    text = time
    contentDescription = time
    invalidate()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val side = (sizeDp * density).toInt()
    setMeasuredDimension(side, side)
  }

  override fun onDraw(canvas: Canvas) {
    val inset = stroke / 2f + 4f * density
    val oval = RectF(inset, inset, width - inset, height - inset)
    canvas.drawOval(oval, track)
    if (fraction > 0f) canvas.drawArc(oval, -90f, 360f * fraction, false, arc)
    // Shrink the time to fit inside the ring: "1h 58m" is wider than "0:38".
    val room = oval.width() - stroke * 2
    val size = label.textSize
    if (label.measureText(text) > room) label.textSize = size * room / max(label.measureText(text), 1f)
    val baseline = height / 2f - (label.descent() + label.ascent()) / 2f
    canvas.drawText(text, width / 2f, baseline, label)
    label.textSize = size
  }
}

/** Children in rows that wrap, like CSS `flex-wrap: wrap` (the tags, the outstation route). */
internal class FlowRow(context: Context, private val gapX: Int, private val gapY: Int) : ViewGroup(context) {
  var centerRows = false

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val maxWidth = MeasureSpec.getSize(widthMeasureSpec) - paddingLeft - paddingRight
    var x = 0
    var y = 0
    var rowHeight = 0
    var widest = 0
    for (index in 0 until childCount) {
      val child = getChildAt(index)
      if (child.visibility == GONE) continue
      child.measure(MeasureSpec.makeMeasureSpec(maxWidth, MeasureSpec.AT_MOST), MeasureSpec.UNSPECIFIED)
      if (x > 0 && x + child.measuredWidth > maxWidth) {
        y += rowHeight + gapY
        x = 0
        rowHeight = 0
      }
      x += child.measuredWidth + gapX
      widest = max(widest, x - gapX)
      rowHeight = max(rowHeight, child.measuredHeight)
    }
    val height = y + rowHeight + paddingTop + paddingBottom
    val width = if (MeasureSpec.getMode(widthMeasureSpec) == MeasureSpec.EXACTLY) {
      MeasureSpec.getSize(widthMeasureSpec)
    } else {
      widest + paddingLeft + paddingRight
    }
    setMeasuredDimension(width, height)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val maxWidth = r - l - paddingLeft - paddingRight
    val rows = mutableListOf<MutableList<View>>(mutableListOf())
    var x = 0
    for (index in 0 until childCount) {
      val child = getChildAt(index)
      if (child.visibility == GONE) continue
      if (x > 0 && x + child.measuredWidth > maxWidth) {
        rows.add(mutableListOf())
        x = 0
      }
      rows.last().add(child)
      x += child.measuredWidth + gapX
    }
    var y = paddingTop
    for (row in rows) {
      if (row.isEmpty()) continue
      val rowWidth = row.sumOf { it.measuredWidth } + gapX * (row.size - 1)
      val rowHeight = row.maxOf { it.measuredHeight }
      var left = paddingLeft + if (centerRows) (maxWidth - rowWidth).coerceAtLeast(0) / 2 else 0
      for (child in row) {
        val top = y + (rowHeight - child.measuredHeight) / 2
        child.layout(left, top, left + child.measuredWidth, top + child.measuredHeight)
        left += child.measuredWidth + gapX
      }
      y += rowHeight + gapY
    }
  }
}

internal fun Context.dp(value: Int): Int =
  TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

internal fun Context.dpf(value: Float): Float =
  TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, resources.displayMetrics)
