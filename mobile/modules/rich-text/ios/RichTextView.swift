// A paragraph of rich text on the iPhone: a UITextView (not editable,
// selectable, not scrollable) sized to its text, with pictures (formulas)
// in its lines.
//
// - Selection is the system's own: long press, handles, the edit menu.
// - A picture is one attachment character, so a selection takes it whole.
//   Copy and Share put its copy text ("x²") in its place (copy(_:),
//   plainText(in:)), never the object-replacement character.
// - Links are UIKit's own: each link run carries the standard .link
//   attribute, so the text view itself hit-tests a tap on it (no
//   window-wide hit test) and VoiceOver finds and opens it as a link (the
//   Links rotor) with no accessibility code here. The delegate turns the
//   link's address back into its id for onLinkPress, and suppresses the
//   link's long-press preview, so a long press always starts a selection.
// - Accessibility is the text view's own (the owner, 2026-12-04: no extra
//   paths), with one change: its value reads each picture by its spoken
//   text, as UIKit's own reads an attachment as nothing.
// - Height: worked out for the width React Native gives the view and set
//   on its layout node (setStyleSize: an immediate, synchronous update on
//   the main thread), so the view is never drawn at a wrong height first.
// - TextKit 1 (an own NSLayoutManager): its line-fragment delegate gives
//   each line the paragraph's least line height with the words centred in
//   it, as React Native's Text does; a line holding a taller picture grows
//   to fit it, as the words-and-formulas rows it replaces did. TextKit draws
//   the pictures (image attachments).
import ExpoModulesCore
import UIKit

extension NSAttributedString.Key {
  /// What Copy gives for this character in place of itself (a picture's copy text).
  static let richTextCopy = NSAttributedString.Key("RichTextCopy")
}

/// A picture in the line, drawn by TextKit itself: its image is the
/// picture at the screen's scale (RichTextPictures), its bounds put the
/// picture's descent below the baseline. The image reaches `bleed` above and
/// below the picture's box, so a glyph's anti-aliased edge on the box's very
/// top or bottom is drawn, not cut (as SVG's overflow: visible); not to the
/// sides, which would widen the picture in its line.
///
/// (A first version drew the pictures itself in the layout manager's
/// drawGlyphs, to bleed on all sides; on the iPhone simulator it put a
/// fraction a descent too low and cut its bottom off, 2026-12-04.)
final class RichTextAttachment: NSTextAttachment {
  init(run: RichTextRun, scale: CGFloat) {
    super.init(data: nil, ofType: nil)
    let inkKey = UInt32(truncatingIfNeeded: Int64(run.color))
    image = RichTextPictures.image(run: run, ink: RichTextColour.ui(inkKey), inkKey: inkKey, scale: scale)
    let bleed = RichTextPictures.bleed
    bounds = CGRect(x: 0, y: -run.descent - bleed, width: run.width, height: run.height + 2 * bleed)
  }

  required init?(coder: NSCoder) { fatalError("not used") }
}

/// TextKit 1's layout manager, with the paragraph's line height.
final class RichTextLayoutManager: NSLayoutManager, NSLayoutManagerDelegate {
  /// The least height of a line, in points; 0 for the font's own.
  var minLineHeight: CGFloat = 0
  var scale: CGFloat = UIScreen.main.scale

  override init() {
    super.init()
    delegate = self
    // Lines are laid out on demand, a paragraph at a time; nothing to gain
    // from laying out in the background.
    allowsNonContiguousLayout = false
  }

  required init?(coder: NSCoder) { fatalError("not used") }

// Each line at least minLineHeight high, its contents centred in it (the
  // extra split above and below the baseline), as React Native's Text
  // centres its words in a lineHeight. A line already taller is left.
  func layoutManager(_ layoutManager: NSLayoutManager,
                     shouldSetLineFragmentRect lineFragmentRect: UnsafeMutablePointer<CGRect>,
                     lineFragmentUsedRect: UnsafeMutablePointer<CGRect>,
                     baselineOffset: UnsafeMutablePointer<CGFloat>,
                     in textContainer: NSTextContainer,
                     forGlyphRange glyphRange: NSRange) -> Bool {
    let natural = lineFragmentRect.pointee.height
    guard minLineHeight > natural else { return false }
    let extra = minLineHeight - natural
    lineFragmentRect.pointee.size.height = minLineHeight
    lineFragmentUsedRect.pointee.size.height = max(lineFragmentUsedRect.pointee.height, minLineHeight)
    baselineOffset.pointee += extra / 2
    return true
  }
}

final class RichTextTextView: UITextView {
  let manager = RichTextLayoutManager()
  /// A heading: VoiceOver's header trait on top of the text view's own.
  var isHeading = false

  override var accessibilityTraits: UIAccessibilityTraits {
    get { isHeading ? super.accessibilityTraits.union(.header) : super.accessibilityTraits }
    set { super.accessibilityTraits = newValue }
  }
  /// The paragraph with each picture as its spoken text.
  var spoken = ""

  /// VoiceOver reads a text view's value, and UIKit's own leaves a picture
  /// out of it (an attachment character is read as nothing, its label
  /// unused: seen in the simulator's accessibility tree, 2026-12-04). The
  /// value is the same text with each picture's spoken text in its place;
  /// the links stay UIKit's own elements.
  override var accessibilityValue: String? {
    get { spoken }
    set { _ = newValue }
  }

  init() {
    let storage = NSTextStorage()
    storage.addLayoutManager(manager)
    let container = NSTextContainer(size: CGSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
    container.widthTracksTextView = false
    container.lineFragmentPadding = 0
    manager.addTextContainer(container)
    super.init(frame: .zero, textContainer: container)
    isEditable = false
    isScrollEnabled = false
    backgroundColor = .clear
    textContainerInset = .zero
    dataDetectorTypes = []
    // Links are drawn as their runs say (colour, underline), not in the
    // system's tint.
    linkTextAttributes = [:]
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  /// The text's height at `width`, rounded up to a whole pixel.
  func contentHeight(for width: CGFloat) -> CGFloat {
    textContainer.size = CGSize(width: width, height: CGFloat.greatestFiniteMagnitude)
    manager.ensureLayout(for: textContainer)
    let used = manager.usedRect(for: textContainer)
    let s = manager.scale
    return ceil(used.height * s) / s
  }

  /// The text of `range` as Copy gives it: each picture as its copy text.
  func plainText(in range: NSRange) -> String {
    let storage = textStorage
    let whole = storage.string as NSString
    var out = ""
    storage.enumerateAttribute(.richTextCopy, in: range) { value, sub, _ in
      if let s = value as? String { out += s } else { out += whole.substring(with: sub) }
    }
    return out
  }

  override func copy(_ sender: Any?) {
    let range = selectedRange
    guard range.length > 0 else { return }
    UIPasteboard.general.string = plainText(in: range)
  }
}

final class RichTextView: ExpoView, UITextViewDelegate {
  let onLinkPress = EventDispatcher()
  var paragraph = RichTextParagraph()
  var selectable = false
  var header = false

  private let textView = RichTextTextView()
  private var lastWidth: CGFloat = -1
  private var lastHeight: CGFloat = -1
  /// Each link's address (the .link attribute's value) and its id.
  private var linkIds: [URL: String] = [:]

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    textView.delegate = self
    addSubview(textView)
  }

  /// The address a link run carries: its id itself when that is a full
  /// address (so the system's own handling of it is sensible), otherwise
  /// the id under a private scheme. Either way it maps back to the id.
  private static func address(for id: String) -> URL? {
    if let u = URL(string: id), u.scheme != nil { return u }
    let escaped = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
    return URL(string: "x-rich-text-link:\(escaped)")
  }

  /// Builds the text from the paragraph; called once per render's props.
  func apply() {
    let built = NSMutableAttributedString()
    var ids: [URL: String] = [:]
    var spoken = ""
    let scale = window?.screen.scale ?? UIScreen.main.scale
    let aligns: [NSTextAlignment] = [.natural, .center, .right, .justified]
    let style = NSMutableParagraphStyle()
    style.alignment = aligns[max(0, min(3, paragraph.align))]
    style.lineBreakMode = .byWordWrapping
    for run in paragraph.runs {
      let start = built.length
      if run.kind == 1 {
        let piece = NSMutableAttributedString(attachment: RichTextAttachment(run: run, scale: scale))
        let all = NSRange(location: 0, length: piece.length)
        piece.addAttribute(.richTextCopy, value: run.text, range: all)
        // The paragraph's font on the attachment character, so the line's
        // own height and the caret round it are the words'.
        piece.addAttribute(.font, value: Self.font(run), range: all)
        built.append(piece)
        spoken += run.spoken.isEmpty ? run.text : run.spoken
      } else {
        var attrs: [NSAttributedString.Key: Any] = [
          .font: Self.font(run),
          .foregroundColor: RichTextColour.ui(run.color),
        ]
        if run.background != 0 { attrs[.backgroundColor] = RichTextColour.ui(run.background) }
        if run.underline { attrs[.underlineStyle] = NSUnderlineStyle.single.rawValue }
        if run.strike { attrs[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
        if run.letterSpacing != 0 { attrs[.kern] = run.letterSpacing }
        built.append(NSAttributedString(string: run.text, attributes: attrs))
        spoken += run.text
      }
      let range = NSRange(location: start, length: built.length - start)
      if !run.link.isEmpty, range.length > 0, let url = Self.address(for: run.link) {
        ids[url] = run.link
        built.addAttribute(.link, value: url, range: range)
      }
    }
    built.addAttribute(.paragraphStyle, value: style, range: NSRange(location: 0, length: built.length))
    textView.manager.minLineHeight = CGFloat(paragraph.lineHeight)
    textView.manager.scale = scale
    textView.textStorage.setAttributedString(built)
    textView.spoken = spoken
    linkIds = ids
    textView.isSelectable = selectable
    // The text view's own accessibility, with the header trait on a heading
    // (VoiceOver's headings rotor finds it).
    textView.isHeading = header
    if !selectable { textView.selectedRange = NSRange(location: 0, length: 0) }
    // New text: measured again, and its height always sent (a view React
    // Native reuses for another paragraph has a new layout node, which has
    // no height yet even when the text's is the same as before).
    lastWidth = -1
    lastHeight = -1
    measure()
  }

  static func font(_ run: RichTextRun) -> UIFont {
    let size = CGFloat(run.size)
    let weight = Self.weight(run.weight)
    var font: UIFont
    if run.mono {
      // Menlo, as React Native's code text was on the iPhone.
      font = UIFont(name: run.weight >= 600 ? "Menlo-Bold" : "Menlo-Regular", size: size)
        ?? UIFont.monospacedSystemFont(ofSize: size, weight: weight)
    } else {
      font = UIFont.systemFont(ofSize: size, weight: weight)
    }
    if run.italic, let d = font.fontDescriptor.withSymbolicTraits(font.fontDescriptor.symbolicTraits.union(.traitItalic)) {
      font = UIFont(descriptor: d, size: size)
    }
    return font
  }

  /// CSS weights as UIKit's, as React Native maps them.
  static func weight(_ w: Int) -> UIFont.Weight {
    switch w {
    case ..<150: return .ultraLight
    case ..<250: return .thin
    case ..<350: return .light
    case ..<450: return .regular
    case ..<550: return .medium
    case ..<650: return .semibold
    case ..<750: return .bold
    case ..<850: return .heavy
    default: return .black
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    textView.frame = CGRect(origin: .zero, size: CGSize(width: bounds.width, height: max(bounds.height, lastHeight)))
    measure()
  }

  /// Sets the view's height to its text's for the width it has, when that
  /// changed. React Native lays the view out at the new height before the
  /// frame is drawn.
  private func measure() {
    let width = bounds.width
    guard width > 0, width != lastWidth else { return }
    lastWidth = width
    let height = textView.contentHeight(for: width)
    guard abs(height - lastHeight) >= 0.5 / textView.manager.scale else { return }
    lastHeight = height
    textView.frame = CGRect(x: 0, y: 0, width: width, height: height)
    setStyleSize(nil, height: NSNumber(value: Double(height)))
  }

  // MARK: Links

  /// A tap on a link, or VoiceOver opening it (iOS 17 on).
  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, primaryActionFor textItem: UITextItem, defaultAction: UIAction) -> UIAction? {
    guard case .link(let url) = textItem.content, let id = linkIds[url] else { return nil }
    return UIAction { [weak self] _ in self?.onLinkPress(["id": id]) }
  }

  /// No preview menu on a long press of a link (iOS 17 on): a long press
  /// selects, as anywhere else in the paragraph.
  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, menuConfigurationFor textItem: UITextItem, defaultMenu: UIMenu) -> UITextItem.MenuConfiguration? {
    nil
  }

  /// The same before iOS 17: a tap (or VoiceOver) opens the link; the
  /// preview and its actions are never shown.
  func textView(_ textView: UITextView, shouldInteractWith URL: URL, in characterRange: NSRange, interaction: UITextItemInteraction) -> Bool {
    if interaction == .invokeDefaultAction, let id = linkIds[URL] { onLinkPress(["id": id]) }
    return false
  }

  // MARK: The edit menu

  /// The system's menu, with Share given the selection's text as Copy gives
  /// it (each picture as its copy text).
  func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
    let text = self.textView.plainText(in: range)
    return UIMenu(children: suggestedActions.map { withOwnShare($0, text: text) })
  }

  private func withOwnShare(_ e: UIMenuElement, text: String) -> UIMenuElement {
    if let menu = e as? UIMenu {
      if menu.identifier == .share { return UIMenu(title: menu.title, options: menu.options, children: [share(text)]) }
      return menu.replacingChildren(menu.children.map { withOwnShare($0, text: text) })
    }
    if let command = e as? UICommand, NSStringFromSelector(command.action) == "_share:" { return share(text) }
    return e
  }

  private func share(_ text: String) -> UIAction {
    UIAction(title: NSLocalizedString("Share…", comment: "Share the selected text"),
             image: UIImage(systemName: "square.and.arrow.up")) { [weak self] _ in
      guard let self, let top = self.topController() else { return }
      let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
      // On an iPad the sheet points at the selection.
      sheet.popoverPresentationController?.sourceView = self.textView
      if let r = self.textView.selectedTextRange {
        sheet.popoverPresentationController?.sourceRect = self.textView.firstRect(for: r)
      }
      top.present(sheet, animated: true)
    }
  }

  private func topController() -> UIViewController? {
    var top = window?.rootViewController
    while let next = top?.presentedViewController { top = next }
    return top
  }
}
