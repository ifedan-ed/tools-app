// A picture's drawing ops (src/svgPicture.ts says what they are) read into
// paths once, and drawn into an image at the screen's scale. Both are
// cached: the read drawing by its id, the image by id, size, colour and
// scale, so a formula met again (the same option in a question list, a
// lesson scrolled back up) is never read or drawn twice.
import UIKit

/// One step of a drawing, read from the ops.
enum RichTextOp {
  case fill(CGPath)
  case stroke(CGPath, CGFloat)
  case fillStroke(CGPath, CGFloat)
  /// nil: the run's own colour (currentColor).
  case ink(UIColor?)
  case clip(CGRect)
  case unclip
  case text(String, CGPoint, CGFloat, bold: Bool, italic: Bool, family: Character)
}

final class RichTextDrawing {
  let ops: [RichTextOp]
  let width: CGFloat
  let height: CGFloat

  init(ops: [RichTextOp], width: CGFloat, height: CGFloat) {
    self.ops = ops
    self.width = width
    self.height = height
  }

  /// The ops read into paths. A token this reader does not know means the
  /// JavaScript and native sides disagree: the drawing stops there (what was
  /// read is kept), rather than drawing something else.
  static func read(_ source: String, width: CGFloat, height: CGFloat) -> RichTextDrawing {
    var out: [RichTextOp] = []
    let tokens = source.split(separator: " ", omittingEmptySubsequences: true)
    var i = 0
    // A token missing or not a number ends the reading (i past the end).
    func num() -> CGFloat {
      guard i < tokens.count, let v = Double(tokens[i]) else { i = tokens.count; return 0 }
      i += 1
      return CGFloat(v)
    }
    func point() -> CGPoint {
      let x = num()
      return CGPoint(x: x, y: num())
    }
    func word() -> Substring? {
      guard i < tokens.count else { return nil }
      i += 1
      return tokens[i - 1]
    }
    // The path being built; each painted path is handed over and a new one
    // started, so the next shape starts empty.
    var path = CGMutablePath()
    func paint(_ make: (CGPath) -> RichTextOp) {
      out.append(make(path))
      path = CGMutablePath()
    }
    while let t = word() {
      switch t {
      case "M": path.move(to: point())
      case "L": path.addLine(to: point())
      case "Q":
        let c = point()
        path.addQuadCurve(to: point(), control: c)
      case "C":
        let c1 = point()
        let c2 = point()
        path.addCurve(to: point(), control1: c1, control2: c2)
      case "Z": path.closeSubpath()
      case "F": paint { .fill($0) }
      case "S":
        let w = num()
        paint { .stroke($0, w) }
      case "B":
        let w = num()
        paint { .fillStroke($0, w) }
      case "K":
        guard let c = word() else { break }
        out.append(.ink(c == "." ? nil : Self.colour(hex: c)))
      case "R":
        let o = point()
        let w = num()
        out.append(.clip(CGRect(x: o.x, y: o.y, width: w, height: num())))
      case "U": out.append(.unclip)
      case "T":
        let at = point()
        let size = num()
        guard let style = word(), let family = word(), let words = word() else { break }
        let flags = Int(style) ?? 0
        out.append(.text(String(words).removingPercentEncoding ?? "", at, size,
                         bold: flags & 1 != 0, italic: flags & 2 != 0, family: family.first ?? "s"))
      default:
        // Unknown: the two sides disagree; stop rather than misdraw.
        i = tokens.count
      }
    }
    return RichTextDrawing(ops: out, width: width, height: height)
  }

  static func colour(hex: Substring) -> UIColor {
    let v = UInt32(hex, radix: 16) ?? 0xff000000
    return RichTextColour.ui(v)
  }

  /// Draws into the current context, the drawing's box scaled to `size`.
  func draw(in ctx: CGContext, size: CGSize, ink: UIColor) {
    ctx.saveGState()
    ctx.scaleBy(x: size.width / width, y: size.height / height)
    var current = ink
    ctx.setFillColor(current.cgColor)
    ctx.setStrokeColor(current.cgColor)
    // Clips open, so a drawing cut short can never restore past its own
    // saved state.
    var clips = 0
    for op in ops {
      switch op {
      case .ink(let c):
        current = c ?? ink
        ctx.setFillColor(current.cgColor)
        ctx.setStrokeColor(current.cgColor)
      case .fill(let p):
        ctx.addPath(p)
        ctx.fillPath()
      case .stroke(let p, let w):
        ctx.setLineWidth(w)
        ctx.addPath(p)
        ctx.strokePath()
      case .fillStroke(let p, let w):
        ctx.addPath(p)
        ctx.fillPath()
        ctx.setLineWidth(w)
        ctx.addPath(p)
        ctx.strokePath()
      case .clip(let r):
        ctx.saveGState()
        clips += 1
        ctx.clip(to: r)
      case .unclip:
        guard clips > 0 else { break }
        ctx.restoreGState()
        clips -= 1
        // Ink is not scoped by a clip in the ops (svgPicture tracks one
        // ink for the whole drawing), but restoring the state reverted it.
        ctx.setFillColor(current.cgColor)
        ctx.setStrokeColor(current.cgColor)
      case .text(let s, let at, let fontSize, let bold, let italic, let family):
        let font = Self.font(size: fontSize, bold: bold, italic: italic, family: family)
        // The drawing's y runs down, as UIKit's does, so text draws upright;
        // UIKit places it by its top, the drawing by its baseline.
        let words = NSAttributedString(string: s, attributes: [.font: font, .foregroundColor: current])
        UIGraphicsPushContext(ctx)
        words.draw(at: CGPoint(x: at.x, y: at.y - font.ascender))
        UIGraphicsPopContext()
      }
    }
    for _ in 0..<clips { ctx.restoreGState() }
    ctx.restoreGState()
  }

  static func font(size: CGFloat, bold: Bool, italic: Bool, family: Character) -> UIFont {
    let base: UIFont
    switch family {
    case "m": base = UIFont.monospacedSystemFont(ofSize: size, weight: bold ? .bold : .regular)
    case "n": base = UIFont.systemFont(ofSize: size, weight: bold ? .bold : .regular)
    default: base = UIFont(name: bold ? "TimesNewRomanPS-BoldMT" : "TimesNewRomanPSMT", size: size) ?? UIFont.systemFont(ofSize: size)
    }
    guard italic, let d = base.fontDescriptor.withSymbolicTraits(base.fontDescriptor.symbolicTraits.union(.traitItalic)) else { return base }
    return UIFont(descriptor: d, size: size)
  }
}

/// 32-bit ARGB numbers (src/nativeRuns.ts, argb) as colours.
enum RichTextColour {
  static func ui(_ v: UInt32) -> UIColor {
    UIColor(red: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255,
            blue: CGFloat(v & 0xff) / 255, alpha: CGFloat((v >> 24) & 0xff) / 255)
  }

  static func ui(_ d: Double) -> UIColor { ui(UInt32(truncatingIfNeeded: Int64(d))) }
}

/// The two caches. NSCache drops entries under memory pressure on its own;
/// the image cache is also bounded by bytes.
enum RichTextPictures {
  private static let drawings: NSCache<NSString, RichTextDrawing> = {
    let c = NSCache<NSString, RichTextDrawing>()
    c.countLimit = 2000
    return c
  }()

  private static let images: NSCache<NSString, UIImage> = {
    let c = NSCache<NSString, UIImage>()
    // About 300 formulas of 60 × 25 points at 3x; a long lesson's worth.
    c.totalCostLimit = 24 * 1024 * 1024
    return c
  }()

  static func drawing(id: String, ops: String, width: Double, height: Double) -> RichTextDrawing {
    let key = id as NSString
    if let hit = drawings.object(forKey: key) { return hit }
    let d = RichTextDrawing.read(ops, width: CGFloat(width), height: CGFloat(height))
    drawings.setObject(d, forKey: key)
    return d
  }

  /// Room drawn above and below a picture, in points, as SVG's overflow:
  /// visible: a glyph's anti-aliased edge on its box's very top or bottom is
  /// drawn, not cut along it (RichTextAttachment).
  static let bleed: CGFloat = 1

  /// The picture drawn at `size` points in `ink`, at `scale`, with `bleed`
  /// above and below.
  static func image(run: RichTextRun, ink: UIColor, inkKey: UInt32, scale: CGFloat) -> UIImage {
    let size = CGSize(width: run.width, height: run.height)
    let key = "\(run.pictureId)|\(size.width)|\(size.height)|\(inkKey)|\(scale)" as NSString
    if let hit = images.object(forKey: key) { return hit }
    let d = drawing(id: run.pictureId, ops: run.ops, width: run.viewWidth, height: run.viewHeight)
    let format = UIGraphicsImageRendererFormat()
    format.scale = scale
    format.opaque = false
    let full = CGSize(width: size.width, height: size.height + 2 * bleed)
    let image = UIGraphicsImageRenderer(size: full, format: format).image { r in
      r.cgContext.translateBy(x: 0, y: bleed)
      d.draw(in: r.cgContext, size: size, ink: ink)
    }
    images.setObject(image, forKey: key, cost: Int(full.width * full.height * scale * scale * 4))
    return image
  }
}
