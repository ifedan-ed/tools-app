// A picture's drawing ops (src/svgPicture.ts says what they are) read into
// paths once and recorded, per ink, into an android.graphics.Picture: a
// display list that is replayed at whatever scale the line needs, so the
// formula is drawn at the screen's own resolution, crisp, and costs no
// bitmap memory (the iPhone caches images instead; Android phones here are
// often low on memory). Both are cached: the read drawing by its id, the
// recording by id and ink, so a formula met again is never read or recorded
// twice.
package expo.modules.richtext

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Picture
import android.graphics.RectF
import android.graphics.Typeface
import android.util.LruCache
import java.net.URLDecoder

/** One step of a drawing, read from the ops. */
sealed class RichTextOp {
  class Fill(val path: Path) : RichTextOp()
  class Stroke(val path: Path, val width: Float) : RichTextOp()
  class FillStroke(val path: Path, val width: Float) : RichTextOp()
  /** null: the run's own colour (currentColor). */
  class Ink(val color: Int?) : RichTextOp()
  class Clip(val rect: RectF) : RichTextOp()
  object Unclip : RichTextOp()
  class Text(val text: String, val x: Float, val y: Float, val size: Float, val bold: Boolean, val italic: Boolean, val family: Char) : RichTextOp()
}

class RichTextDrawing(val id: String, val ops: List<RichTextOp>, val width: Float, val height: Float) {

  /** Draws the drawing's box scaled to w × h pixels, in `ink`. */
  fun draw(canvas: Canvas, w: Float, h: Float, ink: Int) {
    canvas.save()
    canvas.scale(w / width, h / height)
    canvas.drawPicture(RichTextPictures.recording(this, ink))
    canvas.restore()
  }

  /** Records the ops at the drawing's own size; see the file's top. */
  fun record(ink: Int): Picture {
    val picture = Picture()
    val canvas = picture.beginRecording(Math.ceil(width.toDouble()).toInt().coerceAtLeast(1), Math.ceil(height.toDouble()).toInt().coerceAtLeast(1))
    val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; color = ink }
    val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; color = ink }
    // Clips open, so a drawing cut short can never restore past its own
    // saved state.
    var clips = 0
    for (op in ops) {
      when (op) {
        is RichTextOp.Ink -> {
          val c = op.color ?: ink
          fill.color = c
          stroke.color = c
        }
        is RichTextOp.Fill -> canvas.drawPath(op.path, fill)
        is RichTextOp.Stroke -> {
          stroke.strokeWidth = op.width
          canvas.drawPath(op.path, stroke)
        }
        is RichTextOp.FillStroke -> {
          canvas.drawPath(op.path, fill)
          stroke.strokeWidth = op.width
          canvas.drawPath(op.path, stroke)
        }
        is RichTextOp.Clip -> {
          canvas.save()
          clips++
          canvas.clipRect(op.rect)
        }
        is RichTextOp.Unclip -> if (clips > 0) {
          canvas.restore()
          clips--
        }
        is RichTextOp.Text -> {
          val paint = Paint(fill).apply {
            textSize = op.size
            typeface = typeface(op.bold, op.italic, op.family)
          }
          // Android draws text by its baseline, as the drawing places it.
          canvas.drawText(op.text, op.x, op.y, paint)
        }
      }
    }
    repeat(clips) { canvas.restore() }
    picture.endRecording()
    return picture
  }

  companion object {
    /** The ops read into paths. A token this reader does not know means the
     * JavaScript and native sides disagree: the drawing stops there (what
     * was read is kept), rather than drawing something else. */
    fun read(id: String, source: String, width: Float, height: Float): RichTextDrawing {
      val out = ArrayList<RichTextOp>()
      val tokens = source.split(' ').filter { it.isNotEmpty() }
      var i = 0
      // A token missing or not a number ends the reading.
      fun num(): Float {
        val v = tokens.getOrNull(i)?.toFloatOrNull()
        if (v == null) {
          i = tokens.size
          return 0f
        }
        i++
        return v
      }
      fun word(): String? = tokens.getOrNull(i)?.also { i++ }
      var path = Path()
      fun paint(make: (Path) -> RichTextOp) {
        out.add(make(path))
        path = Path()
      }
      while (true) {
        val t = word() ?: break
        when (t) {
          "M" -> { val x = num(); path.moveTo(x, num()) }
          "L" -> { val x = num(); path.lineTo(x, num()) }
          "Q" -> {
            val cx = num(); val cy = num(); val x = num()
            path.quadTo(cx, cy, x, num())
          }
          "C" -> {
            val x1 = num(); val y1 = num(); val x2 = num(); val y2 = num(); val x = num()
            path.cubicTo(x1, y1, x2, y2, x, num())
          }
          "Z" -> path.close()
          "F" -> paint { RichTextOp.Fill(it) }
          "S" -> { val w = num(); paint { RichTextOp.Stroke(it, w) } }
          "B" -> { val w = num(); paint { RichTextOp.FillStroke(it, w) } }
          "K" -> {
            val c = word() ?: break
            out.add(RichTextOp.Ink(if (c == ".") null else c.toLong(16).toInt()))
          }
          "R" -> {
            val x = num(); val y = num(); val w = num(); val h = num()
            out.add(RichTextOp.Clip(RectF(x, y, x + w, y + h)))
          }
          "U" -> out.add(RichTextOp.Unclip)
          "T" -> {
            val x = num(); val y = num(); val size = num()
            val style = word()?.toIntOrNull() ?: 0
            val family = word()?.firstOrNull() ?: 's'
            val words = word() ?: break
            out.add(RichTextOp.Text(URLDecoder.decode(words, "UTF-8"), x, y, size, style and 1 != 0, style and 2 != 0, family))
          }
          else -> i = tokens.size
        }
      }
      return RichTextDrawing(id, out, width, height)
    }

    fun typeface(bold: Boolean, italic: Boolean, family: Char): Typeface {
      val base = when (family) {
        'm' -> Typeface.MONOSPACE
        'n' -> Typeface.SANS_SERIF
        else -> Typeface.SERIF
      }
      val style = (if (bold) Typeface.BOLD else 0) or (if (italic) Typeface.ITALIC else 0)
      return Typeface.create(base, style)
    }
  }
}

/** The caches. Recordings are small (a display list, not pixels). */
object RichTextPictures {
  private val drawings = LruCache<String, RichTextDrawing>(2000)
  private val recordings = LruCache<String, Picture>(2000)

  fun drawing(id: String, ops: String, width: Double, height: Double): RichTextDrawing {
    drawings.get(id)?.let { return it }
    val d = RichTextDrawing.read(id, ops, width.toFloat(), height.toFloat())
    drawings.put(id, d)
    return d
  }

  fun recording(d: RichTextDrawing, ink: Int): Picture {
    val key = "${d.id}|$ink"
    recordings.get(key)?.let { return it }
    val p = d.record(ink)
    recordings.put(key, p)
    return p
  }
}
