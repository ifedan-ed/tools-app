// The rich text module on Android: one view, RichTextView, given the
// paragraph JavaScript resolved (src/nativeRuns.ts). Every field arrives set,
// so nothing here picks a default of its own.
package expo.modules.richtext

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** One run: words in one style, or a picture (kind 1). See NativeRun in
 * src/types.ts for each field. */
class RichTextRun : Record {
  @Field val kind: Int = 0
  @Field val text: String = ""
  @Field val spoken: String = ""
  @Field val size: Double = 0.0
  @Field val weight: Int = 400
  @Field val italic: Boolean = false
  @Field val mono: Boolean = false
  @Field val color: Double = 0.0
  @Field val background: Double = 0.0
  @Field val underline: Boolean = false
  @Field val strike: Boolean = false
  @Field val letterSpacing: Double = 0.0
  @Field val link: String = ""
  @Field val pictureId: String = ""
  @Field val ops: String = ""
  @Field val viewWidth: Double = 0.0
  @Field val viewHeight: Double = 0.0
  @Field val width: Double = 0.0
  @Field val height: Double = 0.0
  @Field val descent: Double = 0.0
}

class RichTextParagraph : Record {
  @Field val runs: List<RichTextRun> = emptyList()
  @Field val lineHeight: Double = 0.0
  @Field val align: Int = 0
}

class RichTextModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RichText")

    View(RichTextView::class) {
      Events("onLinkPress")

      Prop("paragraph") { view: RichTextView, paragraph: RichTextParagraph ->
        view.paragraph = paragraph
      }

      Prop("selectable") { view: RichTextView, selectable: Boolean ->
        view.selectable = selectable
      }

      // A heading: the TextView's own heading flag for TalkBack.
      Prop("header") { view: RichTextView, header: Boolean ->
        view.header = header
      }

      // Built once after all of a render's props have arrived, never once
      // per prop.
      OnViewDidUpdateProps { view: RichTextView ->
        view.apply()
      }
    }
  }
}
