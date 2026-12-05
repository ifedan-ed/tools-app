// The spans a paragraph is built from on Android.
package expo.modules.richtext

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.text.TextPaint
import android.text.style.ClickableSpan
import android.text.style.LineHeightSpan
import android.text.style.MetricAffectingSpan
import android.text.style.ReplacementSpan
import android.view.View
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** A run's font: its size in pixels (always set: a run never falls back to
 * a size of 0, as runs did in the view this replaces), weight, slant,
 * family and letter spacing. One span per run, so nothing is inherited by
 * accident from a neighbour. */
class RichTextFontSpan(private val sizePx: Float, private val face: Typeface, private val spacingPx: Float) : MetricAffectingSpan() {
  override fun updateMeasureState(paint: TextPaint) = applyTo(paint)
  override fun updateDrawState(paint: TextPaint) = applyTo(paint)

  private fun applyTo(paint: TextPaint) {
    paint.textSize = sizePx
    paint.typeface = face
    // Android's letter spacing is in ems; the run's is in pixels.
    paint.letterSpacing = if (sizePx > 0) spacingPx / sizePx else 0f
  }

  companion object {
    /** The system font (or monospace) at a CSS weight and slant. */
    fun typeface(weight: Int, italic: Boolean, mono: Boolean): Typeface {
      val family = if (mono) Typeface.MONOSPACE else Typeface.DEFAULT
      return if (Build.VERSION.SDK_INT >= 28) {
        Typeface.create(family, weight.coerceIn(1, 1000), italic)
      } else {
        // Before Android 9 a typeface has only regular and bold.
        Typeface.create(family, (if (weight >= 600) Typeface.BOLD else 0) or (if (italic) Typeface.ITALIC else 0))
      }
    }
  }
}

/** A link's run: tapped through RichTextTextView's own touch handling (a
 * selectable TextView takes taps for selection, so LinkMovementMethod is
 * not used), and found by TalkBack in the text's links. Draws nothing of
 * its own: the run's colour and underline are its own spans. */
class RichTextLinkSpan(val id: String, private val open: (String) -> Unit) : ClickableSpan() {
  override fun onClick(widget: View) = open(id)
  override fun updateDrawState(ds: TextPaint) {}
}

/** A picture in the line. Its characters are the picture's copy text, so
 * Copy and Share give text; this span draws the picture over them and
 * takes the picture's width in the line. Its top stands `height − descent`
 * above the baseline and its bottom `descent` below it; a line holding it
 * grows to fit it, never shrinks below the words'. */
class RichTextPictureSpan(
  private val drawing: RichTextDrawing,
  private val widthPx: Float,
  private val heightPx: Float,
  private val descentPx: Float,
  private val ink: Int,
) : ReplacementSpan() {
  override fun getSize(paint: Paint, text: CharSequence?, start: Int, end: Int, fm: Paint.FontMetricsInt?): Int {
    if (fm != null) {
      // The paint holds the run's font (RichTextFontSpan is applied first).
      val f = paint.fontMetricsInt
      fm.ascent = min(f.ascent, -ceil(heightPx - descentPx).toInt())
      fm.descent = max(f.descent, ceil(descentPx).toInt())
      fm.top = min(f.top, fm.ascent)
      fm.bottom = max(f.bottom, fm.descent)
      fm.leading = f.leading
    }
    return widthPx.roundToInt()
  }

  override fun draw(canvas: Canvas, text: CharSequence?, start: Int, end: Int, x: Float, top: Int, y: Int, bottom: Int, paint: Paint) {
    canvas.save()
    // y is the line's baseline.
    canvas.translate(x, y - (heightPx - descentPx))
    drawing.draw(canvas, widthPx, heightPx, ink)
    canvas.restore()
  }
}

/** Each line at least `px` high, its contents centred in it (the extra
 * split above and below), as React Native's Text centres its words in a
 * lineHeight. A line already taller (one holding a fraction) is left. */
class RichTextLineHeightSpan(private val px: Int) : LineHeightSpan {
  override fun chooseHeight(text: CharSequence?, start: Int, end: Int, spanstartv: Int, lineHeight: Int, fm: Paint.FontMetricsInt) {
    val natural = fm.descent - fm.ascent
    if (natural >= px) return
    val extra = px - natural
    val up = extra / 2
    fm.ascent -= up
    fm.descent += extra - up
    fm.top = min(fm.top, fm.ascent)
    fm.bottom = max(fm.bottom, fm.descent)
  }
}
