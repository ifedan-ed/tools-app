// A paragraph of rich text on Android: a TextView (selectable with
// setTextIsSelectable, Spannable text) sized to its text, with pictures
// (formulas) in its lines.
//
// - Selection is the system's own: long press, handles, the floating menu.
//   A picture's characters are its copy text ("x²") under a span that draws
//   the picture, so Copy and Share give text with nothing to replace; a
//   selection that ends inside a picture is widened to take it whole.
// - Links are ClickableSpans, tapped through this view's own touch handling
//   (with a few dp of room round the words), since a selectable TextView
//   keeps taps for its selection.
// - TalkBack: the TextView's own accessibility, nothing added (the owner,
//   2026-12-04: no extra paths). Its ClickableSpans are the standard links
//   TalkBack lists and opens; a picture is read as its characters, its copy
//   text ("x²").
// - Every run has its own font span with an explicit size.
// - Height: measured for the width React Native gives the view and set on
//   its layout node (Expo's setStyleSize, flushed before the frame is
//   drawn), so the view is never drawn at a wrong height first.
package expo.modules.richtext

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.RectF
import android.os.Build
import android.text.Layout
import android.text.Selection
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.AlignmentSpan
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
import android.text.style.StrikethroughSpan
import android.text.style.UnderlineSpan
import android.util.TypedValue
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.widget.TextView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** A link's place and what it is. */
class RichTextLink(val start: Int, val end: Int, val id: String)

@SuppressLint("ViewConstructor")
class RichTextTextView(context: Context) : TextView(context) {
  var links: List<RichTextLink> = emptyList()
  var onLink: ((String) -> Unit)? = null

  private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
  private val density = resources.displayMetrics.density
  /** Room round a link's words that still counts as a tap on it: a finger
   * is wider than a short link ("[3]"). */
  private val slop = 8 * density
  private var pressed: RichTextLink? = null
  private var downX = 0f
  private var downY = 0f
  private var downAt = 0L
  private var hadSelection = false
  private var snapping = false

  /** Each line's box of a link, in this view's coordinates. */
  fun boxes(link: RichTextLink): List<RectF> {
    val layout = layout ?: return emptyList()
    val out = ArrayList<RectF>()
    val first = layout.getLineForOffset(link.start)
    val last = layout.getLineForOffset(max(link.start, link.end - 1))
    for (line in first..last) {
      val from = max(link.start, layout.getLineStart(line))
      val to = min(link.end, layout.getLineEnd(line))
      val a = layout.getPrimaryHorizontal(from)
      // At a line's end getPrimaryHorizontal would give the next line's
      // start; the line's own right edge is wanted.
      val b = if (to >= layout.getLineEnd(line)) layout.getLineRight(line) else layout.getPrimaryHorizontal(to)
      out.add(RectF(min(a, b) + totalPaddingLeft, layout.getLineTop(line).toFloat() + totalPaddingTop,
        max(a, b) + totalPaddingLeft, layout.getLineBottom(line).toFloat() + totalPaddingTop))
    }
    return out
  }

  /** The link under a point, if any: the nearest whose boxes, grown by
   * `room`, hold it. */
  fun linkAt(x: Float, y: Float, room: Float = slop): RichTextLink? {
    var best: RichTextLink? = null
    var bestD = Float.MAX_VALUE
    for (l in links) {
      for (r in boxes(l)) {
        if (x < r.left - room || x > r.right + room || y < r.top - room || y > r.bottom + room) continue
        val dx = max(0f, max(r.left - x, x - r.right))
        val dy = max(0f, max(r.top - y, y - r.bottom))
        val d = dx * dx + dy * dy
        if (d < bestD) { bestD = d; best = l }
      }
    }
    return best
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(e: MotionEvent): Boolean {
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downX = e.x
        downY = e.y
        downAt = e.eventTime
        // A tap while a selection shows clears it and opens nothing.
        hadSelection = hasSelection()
        pressed = if (hadSelection) null else linkAt(e.x, e.y)
      }
      MotionEvent.ACTION_MOVE ->
        if (abs(e.x - downX) > touchSlop || abs(e.y - downY) > touchSlop) pressed = null
      MotionEvent.ACTION_UP -> {
        val link = pressed
        pressed = null
        val quick = e.eventTime - downAt < ViewConfiguration.getLongPressTimeout()
        if (link != null && quick && !hasSelection()) {
          super.onTouchEvent(e)
          onLink?.invoke(link.id)
          return true
        }
      }
      MotionEvent.ACTION_CANCEL -> pressed = null
    }
    val handled = super.onTouchEvent(e)
    // Without a selection a TextView ignores touches; a touch that began on
    // a link is kept so its lifting can open it.
    return handled || pressed != null
  }

  /** A selection never ends inside a picture: it is widened to take the
   * picture whole, as one character would be. */
  override fun onSelectionChanged(selStart: Int, selEnd: Int) {
    super.onSelectionChanged(selStart, selEnd)
    if (snapping || selStart == selEnd) return
    val text = text as? Spanned ?: return
    var lo = min(selStart, selEnd)
    var hi = max(selStart, selEnd)
    for (p in text.getSpans(lo, hi, RichTextPictureSpan::class.java)) {
      val ps = text.getSpanStart(p)
      val pe = text.getSpanEnd(p)
      if (lo in (ps + 1) until pe) lo = ps
      if (hi in (ps + 1) until pe) hi = pe
    }
    if (lo == min(selStart, selEnd) && hi == max(selStart, selEnd)) return
    val spannable = this.text as? android.text.Spannable ?: return
    snapping = true
    if (selStart <= selEnd) Selection.setSelection(spannable, lo, hi) else Selection.setSelection(spannable, hi, lo)
    snapping = false
  }
}

class RichTextView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onLinkPress by EventDispatcher()
  var paragraph = RichTextParagraph()
  var selectable = false
  var header = false

  private val density = resources.displayMetrics.density
  private val textView = RichTextTextView(context)
  private var lastWidth = -1
  private var lastHeight = -1

  init {
    clipChildren = false
    textView.includeFontPadding = false
    textView.setPadding(0, 0, 0, 0)
    textView.background = null
    textView.setTextColor(Color.BLACK)
    if (Build.VERSION.SDK_INT >= 23) {
      textView.breakStrategy = Layout.BREAK_STRATEGY_HIGH_QUALITY
      textView.hyphenationFrequency = Layout.HYPHENATION_FREQUENCY_NONE
    }
    textView.onLink = { id -> onLinkPress(mapOf("id" to id)) }
    addView(textView)
  }

  /** Builds the text from the paragraph; called once per render's props. */
  fun apply() {
    val built = SpannableStringBuilder()
    val links = ArrayList<RichTextLink>()
    var baseSize = 0f
    for (run in paragraph.runs) {
      val start = built.length
      val sizePx = (run.size * density).toFloat()
      if (baseSize == 0f) baseSize = sizePx
      val face = RichTextFontSpan.typeface(run.weight, run.italic, run.mono)
      built.append(run.text)
      val end = built.length
      if (end == start) continue
      val ink = argb(run.color)
      built.setSpan(RichTextFontSpan(sizePx, face, (run.letterSpacing * density).toFloat()), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      if (run.kind == 1) {
        val d = RichTextPictures.drawing(run.pictureId, run.ops, run.viewWidth, run.viewHeight)
        built.setSpan(RichTextPictureSpan(d, (run.width * density).toFloat(), (run.height * density).toFloat(),
          (run.descent * density).toFloat(), ink), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      } else {
        built.setSpan(ForegroundColorSpan(ink), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        if (run.background != 0.0) built.setSpan(BackgroundColorSpan(argb(run.background)), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        if (run.underline) built.setSpan(UnderlineSpan(), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        if (run.strike) built.setSpan(StrikethroughSpan(), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }
      if (run.link.isNotEmpty()) {
        built.setSpan(RichTextLinkSpan(run.link) { id -> onLinkPress(mapOf("id" to id)) }, start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        // Neighbouring runs of one link (a bold word inside it) are one link.
        val last = links.lastOrNull()
        if (last != null && last.id == run.link && last.end == start) {
          links[links.size - 1] = RichTextLink(last.start, end, run.link)
        } else {
          links.add(RichTextLink(start, end, run.link))
        }
      }
    }
    if (built.isNotEmpty()) {
      if (paragraph.lineHeight > 0) {
        built.setSpan(RichTextLineHeightSpan(Math.round(paragraph.lineHeight * density).toInt()), 0, built.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
      }
      val alignment = when (paragraph.align) {
        1 -> Layout.Alignment.ALIGN_CENTER
        2 -> Layout.Alignment.ALIGN_OPPOSITE
        else -> Layout.Alignment.ALIGN_NORMAL
      }
      built.setSpan(AlignmentSpan.Standard(alignment), 0, built.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    }
    if (Build.VERSION.SDK_INT >= 26) {
      textView.justificationMode = if (paragraph.align == 3) Layout.JUSTIFICATION_MODE_INTER_WORD else Layout.JUSTIFICATION_MODE_NONE
    }
    // The base size for the caret and an empty paragraph: the first run's.
    if (baseSize > 0f) textView.setTextSize(TypedValue.COMPLEX_UNIT_PX, baseSize)
    textView.links = links
    textView.setTextIsSelectable(selectable)
    // A heading: the TextView's own flag, which TalkBack reads (Android 9 on).
    if (Build.VERSION.SDK_INT >= 28) textView.isAccessibilityHeading = header
    textView.setText(built, TextView.BufferType.SPANNABLE)
    // New text: measured again, and its height always sent (a view React
    // Native reuses for another paragraph has a new layout node, with no
    // height yet even when the text's is the same as before).
    lastWidth = -1
    lastHeight = -1
    relayout()
  }

  private fun argb(d: Double): Int = d.toLong().toInt()

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    relayout()
  }

  /** Lays the text out at the view's width and sets the view's height to
   * the text's, when either changed. */
  private fun relayout() {
    val w = width
    if (w <= 0) return
    if (w != lastWidth) {
      lastWidth = w
      textView.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
    }
    val h = textView.measuredHeight
    textView.layout(0, 0, w, h)
    if (h != lastHeight) {
      lastHeight = h
      shadowNodeProxy.setStyleSize(null, (h / density).toDouble())
    }
  }
}
