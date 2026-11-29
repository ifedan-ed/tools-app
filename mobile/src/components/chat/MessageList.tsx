// The conversation, on white: each question in a grey bubble on the right
// (its photos above it), each answer as plain text under it with its quiet
// action row, then the answer being written. An answer's figures (drawn
// by the server, FigureCard) sit under its text, above the action row. Each row is memoized, so the
// screen redrawing (the streaming answer, an image poll, a sheet opening)
// parses only what changed.
//
// A chat opens at its end, its latest turn just above the box, as the website
// and PedsHub's AI Mode open one: until the conversation is dragged (or
// scrolled away from its end some other way, VoiceOver's too) or a question
// is sent, the view keeps to its end as the conversation lays out (a diagram
// or a picture takes its height late); an answer still being written when
// the chat opens is shown at its end once, then left to grow.
//
// On Send the question scrolls to the top of the view and its answer grows
// below it; the view never follows the growing text. More than 200 pt above
// the end, a round button jumps back down.
//
// On a phone, dragging the conversation puts the keyboard away (DRAG_DISMISS),
// and so does a tap on a question or an answer's text; a tap on a button (a
// citation, Copy) leaves it up.
import { forwardRef, memo, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";

import { askBackParts } from "@/lib/askBack";
import { pictureUri } from "@/lib/attachments";
import { lostCitations } from "@/lib/chatActions";
import { messagePresentation } from "@/lib/chats";
import type { LiveAnswer } from "@/lib/chatStreams";
import { orderSourcesByCitation } from "@/lib/citations";
import { imageSource, type ImageJobDetail } from "@/lib/imageJobs";
import { TRANSLATE_NAMES } from "@/lib/notekit/requests";
import { colors, gutter } from "@/lib/theme";
import type { ChatMessage, ImageJob, Source } from "@/lib/types";
import { Icon } from "../Icon";
import type { ViewedImage } from "../ImageViewer";
import { CitePill, Markdown } from "../Markdown";
import { tap } from "../ui";
import { ActionRow } from "./ActionRow";
import { FigureCard } from "./FigureCard";
import { JumpToBottom } from "./JumpToBottom";
import { StatusLine } from "./StatusLine";
import { StreamingMarkdown } from "./StreamingMarkdown";

export type Translations = Record<number, { lang: string; text: string }>;

/** Scrolled more than this far above the end, Jump to bottom shows: 200 pt. */
export const JUMP_AFTER_PT = 200;
// A drag puts the keyboard away on a phone. Not in the browser build, whose
// scroll view would do it on every scroll, the question pinned on Send too.
const DRAG_DISMISS = Platform.OS === "web" ? "none" : "on-drag";

// What a message's controls do, handed to every row once.
export type RowActions = {
  copy: (m: ChatMessage) => void;
  edit: (index: number) => void;
  regenerate: (index: number) => void;
  /** An answer's own Patient take home and Export PDF. */
  takeHome: (index: number) => void;
  exportPdf: (index: number) => void;
  showOriginal: (index: number) => void;
  setSheet: (sheet: { sources: Source[]; focus?: string; question?: string }) => void;
  setViewing: (image: ViewedImage) => void;
  translate: (index: number) => void;
  /** A question's long-press: Copy, Edit, Translate. */
  questionMenu: (index: number) => void;
  /** An ask-back's option, sent as the next question. */
  choose: (option: string) => void;
  dismissTip: () => void;
};

const languageName = (code: string) => TRANSLATE_NAMES[code] || code;

// ── A question ──────────────────────────────────────────────────────────
export const Question = memo(function Question({ m, i, translated, tip, on }: {
  m: ChatMessage; i: number; translated?: { lang: string; text: string }; tip?: boolean; on: RowActions;
}) {
  const open = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); on.questionMenu(i); };
  return (
    <View style={[q.wrap, i === 0 && { marginTop: 0 }]}>
      {m.attachments?.length ? (
        <View style={q.pics}>
          {m.attachments.map((a, j) => (
            <Pressable key={j} onPress={() => { tap(); on.setViewing({ uri: pictureUri(a) }); }} accessibilityRole="imagebutton" accessibilityLabel={`Photo ${j + 1}`}>
              <Image source={{ uri: pictureUri(a) }} style={q.pic} contentFit="cover" />
            </Pressable>
          ))}
        </View>
      ) : null}
      <Pressable
        // A tap puts the keyboard away, as one on an answer's text does.
        onPress={() => Keyboard.dismiss()}
        onLongPress={open}
        delayLongPress={350}
        style={q.bubble}
        accessibilityRole="text"
        accessibilityLabel={translated ? translated.text : m.content}
        accessibilityHint="Long-press to copy, edit or translate"
        accessibilityActions={[{ name: "copy", label: "Copy" }, { name: "edit", label: "Edit" }, { name: "translate", label: "Translate" }]}
        onAccessibilityAction={(e) => {
          const name = e.nativeEvent.actionName;
          if (name === "copy") on.copy(m);
          else if (name === "edit") on.edit(i);
          else if (name === "translate") on.translate(i);
        }}
        testID="question"
      >
        <Text style={q.text}>{translated ? translated.text : m.content}</Text>
      </Pressable>
      {translated ? (
        <View style={q.translatedRow}>
          <Text style={q.lang}>{languageName(translated.lang)}</Text>
          <Pressable onPress={() => { tap(); on.showOriginal(i); }} hitSlop={8} style={q.original} accessibilityRole="button" accessibilityLabel="Show original">
            <Text style={q.originalText}>Show original</Text>
          </Pressable>
        </View>
      ) : null}
      {tip ? (
        <Pressable onPress={() => { tap(); on.dismissTip(); }} style={q.tip} accessibilityRole="button" accessibilityHint="Dismisses the tip" testID="question-tip">
          <Text style={q.tipText}>Long-press a question to copy or edit it</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

// ── A picture an answer drew ────────────────────────────────────────────
function ImageCard({ jobId, job, onView }: { jobId: string; job?: ImageJobDetail; onView: (image: ViewedImage) => void }) {
  const [aspect, setAspect] = useState(1);
  if (job?.status === "error") return <Text style={a.imageError}>{job.error || "Image generation failed"}</Text>;
  if (job?.status === "done" && job.imageUrl) {
    return (
      <Pressable onPress={() => { tap(); onView({ ...imageSource(job.imageUrl!), jobId }); }} accessibilityRole="imagebutton" accessibilityLabel="Generated image" style={a.imageWrap}>
        <Image source={imageSource(job.imageUrl)} style={[a.image, { aspectRatio: aspect }]} contentFit="contain"
          onLoad={(e) => { const { width, height } = e.source; if (width && height) setAspect(width / height); }} />
      </Pressable>
    );
  }
  return (
    <View style={a.imagePending}>
      <ActivityIndicator color={colors.muted} />
      <Text style={a.imagePendingText}>Generating image…</Text>
    </View>
  );
}

// ── An answer ───────────────────────────────────────────────────────────
export const Answer = memo(function Answer({ m, i, translated, translating, latest, answering, showSources, question, chosen, imageJobState = {}, on }: {
  m: ChatMessage; i: number; translated?: { lang: string; text: string }; translating?: string | null; latest: boolean; answering: boolean;
  showSources: boolean; question: string;
  /** For an ask-back, the question asked after it (the option sent), if any. */
  chosen?: string | null;
  imageJobState?: Record<string, ImageJobDetail>; on: RowActions;
}) {
  // An old chat's clipped answer shows its retained full text, with the website's notice.
  const shown = messagePresentation(m);
  // An ask-back: its question, and its options as buttons (AskBackOptions).
  const askBack = translated ? null : askBackParts(shown.answer);
  // Sources in the order the answer first cites them; the pills and the
  // sheet come from this same walk, so they cannot disagree.
  const ordered = orderSourcesByCitation(shown.answer, m.sources || []).sources;
  const openSources = (focus?: string) => on.setSheet({ sources: ordered, focus, question });
  // A picture in the answer's text opens in the viewer as a figure does: zoomable, with + for the stage.
  const viewPicture = (p: { uri: string; label?: string }) => { tap(); on.setViewing({ uri: p.uri, label: p.label, zoom: true, closeLabel: "Close picture" }); };
  // Citations the translation dropped (the website's lostCitations check).
  const lost = translated ? lostCitations(m.content, translated.text) : [];
  return (
    <View style={a.wrap} testID="answer">
      {translating ? <StatusLine status={`Translating to ${languageName(translating)}…`} /> : null}
      {translated ? (
        // The translation service hands "[n]" back as text; re-linked to
        // this answer's sources, citations stay pills after translation, as
        // the website's showTranslation re-links them.
        <>
          <View style={a.translatedRow}>
            <Icon name="web" size={14} color={colors.muted} />
            <Text style={a.translatedText}>Translated to {languageName(translated.lang)}</Text>
            <Pressable onPress={() => { tap(); on.showOriginal(i); }} hitSlop={8} style={a.original} accessibilityRole="button" accessibilityLabel="Show original">
              <Text style={a.originalText}>Show original</Text>
            </Pressable>
          </View>
          <Markdown variant="chat" sources={ordered} onCite={(n) => openSources(n)} onImage={viewPicture}>{translated.text}</Markdown>
          {lost.length ? (
            // Citations the translation dropped stay reachable, not silently gone.
            <View style={a.lost}>
              <Text style={a.lostTitle}>
                Sources not carried into the translation{" "}
                {lost.map((n) => {
                  const source = ordered.find((s) => String(s.sourceNumber ?? s.number) === String(n));
                  return <CitePill key={n} display={String(source?.number ?? n)} onPress={() => openSources(String(n))} />;
                })}
              </Text>
            </View>
          ) : null}
        </>
      ) : (
        <Markdown variant="chat" sources={ordered} onCite={(n) => openSources(n)} onImage={viewPicture}>{askBack ? askBack.question : shown.answer}</Markdown>
      )}
      {askBack ? (
        <AskBackOptions options={askBack.options} chosen={chosen ?? null} locked={!latest || answering || chosen != null} onChoose={on.choose} />
      ) : null}
      {shown.notice ? <Text style={a.notice}>{shown.notice}</Text> : null}
      {(m.imageJobs || []).map((j) => <ImageCard key={j.jobId} jobId={j.jobId} job={imageJobState[j.jobId]} onView={on.setViewing} />)}
      {(m.figures || []).map((f, k) => <FigureCard key={k} figure={f} onView={on.setViewing} />)}
      <ActionRow
        onCopy={() => on.copy(m)}
        onTranslate={() => on.translate(i)}
        translating={!!translating}
        translatedOn={!!translated}
        onRegenerate={latest ? () => on.regenerate(i) : undefined}
        regenerateDisabled={answering}
        onTakeHome={() => on.takeHome(i)}
        onExportPdf={() => on.exportPdf(i)}
        sourceCount={showSources ? ordered.length : 0}
        onSources={() => openSources()}
      />
    </View>
  );
});

/**
 * An ask-back's options, as buttons that send themselves. Only the latest
 * answer's can be sent, and not while an answer is written: once anything
 * follows, they stay visible and go inert, and the one sent says so.
 */
function AskBackOptions({ options, chosen, locked, onChoose }: { options: string[]; chosen: string | null; locked: boolean; onChoose: (option: string) => void }) {
  return (
    <View style={a.options} accessibilityLabel="Reply with one of these" testID="askback-options">
      {options.map((option) => {
        const picked = chosen === option;
        return (
          <Pressable key={option} disabled={locked} onPress={() => { tap(); onChoose(option); }}
            style={({ pressed }) => [a.option, picked && a.optionChosen, locked && !picked && a.optionLocked, pressed && !locked && a.optionPressed]}
            accessibilityRole="button" accessibilityLabel={option} accessibilityState={{ disabled: locked, selected: picked }} aria-selected={picked} testID="askback-option">
            <Text style={[a.optionText, picked && a.optionTextChosen]}>{option}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The answer being written: its status line (and steps), the sources pill once they are in, and the text so far. */
export function StreamingAnswer({ live, showSources, onSources }: { live: LiveAnswer; showSources: boolean; onSources: (sources: Source[]) => void }) {
  return (
    <View style={a.wrap} testID="streaming-answer" accessibilityState={{ busy: true }}>
      <StatusLine status={live.detached ? "Still writing the answer…" : live.status} steps={live.steps}
        sources={live.sources} showSources={showSources} onSources={() => onSources(live.sources)} />
      {/* Revealed steadily, only its finished markdown, a block at a time (StreamingMarkdown). */}
      {live.partial ? <StreamingMarkdown text={live.partial} sources={live.sources} /> : null}
    </View>
  );
}

// ── The list ────────────────────────────────────────────────────────────
export type MessageListHandle = { scrollToEnd: () => void };

export const MessageList = forwardRef<MessageListHandle, {
  messages: ChatMessage[];
  live: LiveAnswer | null;
  translated: Translations;
  translating: { index: number; lang: string } | null;
  imageJobState: Record<string, ImageJobDetail>;
  /** Pictures saved with this chat from before Create image was retired. */
  chatImages: ImageJob[];
  showSources: boolean;
  /** Index of the question just sent: it scrolls to the top. */
  pinned: number | null;
  tipAt: number | null;
  on: RowActions;
  onScrolled: (under: boolean) => void;
  footer?: ReactNode;
}>(function MessageList({ messages, live, translated, translating, imageJobState, chatImages, showSources, pinned, tipAt, on, onScrolled, footer }, ref) {
  const scroll = useRef<ScrollView>(null);
  // The view's own numbers, read in scroll handlers only.
  const at = useRef({ offset: 0, height: 0, content: 0, turnY: -1, pinnedTo: -1, pins: 0 });
  // Opening: the view keeps to the conversation's end (the header comment says until when).
  const opening = useRef(true);
  const [viewport, setViewport] = useState(0);
  const [jump, setJump] = useState(false);
  const [under, setUnder] = useState(false);
  useImperativeHandle(ref, () => ({ scrollToEnd: () => scroll.current?.scrollToEnd({ animated: true }) }), []);

  const answering = !!live && (live.phase === "streaming" || live.phase === "saving");
  const lastAnswer = (() => { for (let k = messages.length - 1; k >= 0; k--) if (messages[k].role === "assistant") return k; return -1; })();
  const questionBefore = (k: number) => { for (let j = k - 1; j >= 0; j--) if (messages[j].role === "user") return messages[j].content; return ""; };

  // The question just sent goes to the top once the room below it is laid
  // out (scrolling earlier is cut short by the content's old height).
  const pinPending = useRef(false);
  const pin = () => {
    if (!pinPending.current) return;
    const { turnY, content, height } = at.current;
    if (turnY < 0 || content < turnY + height - 40) return;
    pinPending.current = false;
    at.current.pins++;
    setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, turnY - 12), animated: true }), 16);
  };

  const update = () => {
    const { offset, height, content } = at.current;
    const isUnder = offset > 2;
    if (isUnder !== under) { setUnder(isUnder); onScrolled(isUnder); }
    const far = content - (offset + height) > JUMP_AFTER_PT;
    if (far !== jump) setJump(far);
  };

  const row = (m: ChatMessage, k: number) => (m.role === "user" ? (
    <Question key={k} m={m} i={k} translated={translated[k]} tip={tipAt === k} on={on} />
  ) : (
    <Answer key={k} m={m} i={k} translated={translated[k]} translating={translating?.index === k ? translating.lang : null} latest={k === lastAnswer}
      answering={answering} showSources={showSources} question={questionBefore(k)}
      chosen={messages[k + 1]?.role === "user" ? messages[k + 1].content : null}
      imageJobState={m.imageJobs?.length ? imageJobState : undefined} on={on} />
  ));

  // The turn just asked: its question at the top, room below it for the answer.
  const turnStart = pinned !== null && pinned >= 0 && pinned < messages.length ? pinned : -1;
  const before = turnStart >= 0 ? messages.slice(0, turnStart) : messages;
  const turn = turnStart >= 0 ? messages.slice(turnStart) : [];
  // While opening, a change in the conversation's height scrolls it to its
  // end at once (no animation), so the chat is first seen there.
  const keepToEnd = () => {
    if (!opening.current) return;
    if (turnStart >= 0) { opening.current = false; return; }
    const { content, height } = at.current;
    at.current.offset = Math.max(0, content - height);
    scroll.current?.scrollToEnd({ animated: false });
    if (answering) opening.current = false;
  };
  const tail = (
    <>
      {live?.phase === "streaming" ? <StreamingAnswer live={live} showSources={showSources} onSources={(sources) => on.setSheet({ sources, question: live.question.content })} /> : null}
      {chatImages.map((j) => (
        <View key={j.jobId} style={a.wrap}><ImageCard jobId={j.jobId} job={imageJobState[j.jobId]} onView={on.setViewing} /></View>
      ))}
    </>
  );

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={l.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={DRAG_DISMISS}
        scrollEventThrottle={16}
        onScrollBeginDrag={() => { opening.current = false; }}
        onScroll={(e) => {
          at.current.offset = e.nativeEvent.contentOffset.y;
          if (at.current.height > 0 && at.current.content - (at.current.offset + at.current.height) > JUMP_AFTER_PT) opening.current = false;
          update();
        }}
        onContentSizeChange={(_w, h) => { at.current.content = h; keepToEnd(); update(); pin(); }}
        onLayout={(e) => {
          const height = e.nativeEvent.layout.height;
          const shrank = at.current.height - height;
          at.current.height = height;
          setViewport(height);
          // As the keyboard opens (or the box grows), what sat just above the
          // box stays in sight — unless a question has been sent meanwhile:
          // its scroll to the top goes first.
          if (shrank > 0) {
            const pins = at.current.pins;
            setTimeout(() => { if (at.current.pins === pins) scroll.current?.scrollTo({ y: at.current.offset + shrank, animated: false }); }, 80);
          }
        }}
        testID="messages"
      >
        {before.map((m, k) => row(m, k))}
        {turnStart >= 0 ? (
          <View style={{ minHeight: Math.max(0, viewport - 24) }} onLayout={(e) => {
            at.current.turnY = e.nativeEvent.layout.y;
            if (at.current.pinnedTo !== turnStart) { at.current.pinnedTo = turnStart; pinPending.current = true; pin(); }
          }}>
            {turn.map((m, k) => row(m, turnStart + k))}
            {tail}
          </View>
        ) : tail}
        {footer}
      </ScrollView>
      {jump ? <JumpToBottom onPress={() => scroll.current?.scrollToEnd({ animated: true })} /> : null}
    </View>
  );
});

const q = StyleSheet.create({
  wrap: { alignItems: "flex-end", marginTop: 28 },
  pics: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 6, marginBottom: 6, maxWidth: "82%" },
  pic: { width: 72, height: 72, borderRadius: 12, backgroundColor: colors.fill },
  bubble: { maxWidth: "82%", backgroundColor: colors.fill, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 },
  text: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  translatedRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 },
  lang: { color: colors.muted, fontSize: 12.5 },
  original: { minHeight: 32, justifyContent: "center" },
  originalText: { color: colors.primary, fontSize: 13, fontWeight: "600" },
  tip: { marginTop: 8, backgroundColor: colors.ink, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, maxWidth: "82%" },
  tipText: { color: "#fff", fontSize: 13.5, lineHeight: 19 },
});

const a = StyleSheet.create({
  wrap: { marginTop: 16 },
  translatedRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32, marginBottom: 6 },
  translatedText: { flex: 1, color: colors.muted, fontSize: 13 },
  original: { minHeight: 32, justifyContent: "center", paddingLeft: 8 },
  originalText: { color: colors.primary, fontSize: 13, fontWeight: "600" },
  lost: { marginBottom: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.sidebar },
  lostTitle: { color: colors.muted, fontSize: 12.5, lineHeight: 22, fontWeight: "600" },
  notice: { color: colors.muted, fontSize: 13.5, fontStyle: "italic", marginBottom: 8 },
  imageWrap: { marginBottom: 12 },
  image: { width: "100%", maxHeight: 300, borderRadius: 16, backgroundColor: colors.fill },
  imagePending: { height: 220, borderRadius: 16, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 12 },
  imagePendingText: { color: colors.secondary, fontSize: 14 },
  imageError: { color: colors.dangerText, fontSize: 14, marginBottom: 12 },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4, marginBottom: 12 },
  option: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.card },
  optionPressed: { backgroundColor: colors.fill },
  optionLocked: { opacity: 0.55 },
  optionChosen: { borderColor: colors.ink, backgroundColor: colors.fill },
  optionText: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: "500" },
  optionTextChosen: { fontWeight: "600" },
});

const l = StyleSheet.create({
  content: { paddingTop: 12, paddingHorizontal: gutter, paddingBottom: 16 },
});
