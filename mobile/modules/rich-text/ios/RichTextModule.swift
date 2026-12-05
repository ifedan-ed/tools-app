// The rich text module on the iPhone: one view, RichTextView, given the
// paragraph JavaScript resolved (src/nativeRuns.ts). Every field arrives set,
// so nothing here picks a default of its own.
import ExpoModulesCore

/// One run: words in one style, or a picture (kind 1). See NativeRun in
/// src/types.ts for each field.
struct RichTextRun: Record {
  @Field var kind: Int = 0
  @Field var text: String = ""
  @Field var spoken: String = ""
  @Field var size: Double = 0
  @Field var weight: Int = 400
  @Field var italic: Bool = false
  @Field var mono: Bool = false
  @Field var color: Double = 0
  @Field var background: Double = 0
  @Field var underline: Bool = false
  @Field var strike: Bool = false
  @Field var letterSpacing: Double = 0
  @Field var link: String = ""
  @Field var pictureId: String = ""
  @Field var ops: String = ""
  @Field var viewWidth: Double = 0
  @Field var viewHeight: Double = 0
  @Field var width: Double = 0
  @Field var height: Double = 0
  @Field var descent: Double = 0
}

struct RichTextParagraph: Record {
  @Field var runs: [RichTextRun] = []
  @Field var lineHeight: Double = 0
  @Field var align: Int = 0
}

public class RichTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RichText")

    View(RichTextView.self) {
      Events("onLinkPress")

      Prop("paragraph") { (view: RichTextView, paragraph: RichTextParagraph) in
        view.paragraph = paragraph
      }

      Prop("selectable") { (view: RichTextView, selectable: Bool) in
        view.selectable = selectable
      }

      // A heading: the text view's own header trait for VoiceOver.
      Prop("header") { (view: RichTextView, header: Bool) in
        view.header = header
      }

      // Built once after all of a render's props have arrived, never once
      // per prop.
      OnViewDidUpdateProps { (view: RichTextView) in
        view.apply()
      }
    }
  }
}
