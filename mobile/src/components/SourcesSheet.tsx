// The sources behind an answer, in the order it first cites them: each with
// its number and title, a meta line ("Page 3 · Pathway", "Not cited" for one
// the search found but the answer didn't use; for admins its priority,
// boost and score), at most two plain-word badges, and the passage the
// assistant was given — six lines, with Show all for the whole of it (up to
// 10,000 characters); a short one whole. Opened from "N sources", or a citation pill: that
// source is open in full, tinted, with a blue bar, and scrolled to. A PubMed
// paper shows its reference, its PMID linking to PubMed, labelled PubMed.
import { useRef, useState } from "react";
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { isPubMedSource, paperCitation, paperUrl, sourceBadges, sourceMeta } from "@/lib/sourceLabels";
import { colors } from "@/lib/theme";
import type { Source } from "@/lib/types";
import { Icon } from "./Icon";
import { ReadingText } from "./ReadingText";

/** The most of a passage Show all shows: 10,000 characters. */
export const EXCERPT_MAX = 10_000;
/** A passage longer than this is cut to six lines, with Show all. */
const EXCERPT_CUT = 280;

export function sourceNumber(s: Source, i: number): string {
  return String(s.number ?? i + 1);
}

// What a chip's href names and a tap must resolve by: the source's identity,
// not the position it sits at in a list ordered by citation.
function sourceIdentity(s: Source, i: number): string {
  return String(s.sourceNumber ?? s.number ?? i + 1);
}

export function SourcesSheet({ sources, focus, onClose, question, isAdmin = false }: {
  sources: Source[] | null; focus?: string | null; onClose: () => void;
  /** The question the answer was to ("Cited in the answer to “…”"). */
  question?: string;
  /** Admins also see each source's priority, boost and score. */
  isAdmin?: boolean;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const scroll = useRef<ScrollView>(null);
  const list = sources || [];
  return (
    <Modal visible={!!sources} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={["top", "bottom", "left", "right"]} style={{ flex: 1, backgroundColor: colors.card }} testID="sources-sheet">
        <View style={st.head}>
          <Text style={st.h1} accessibilityRole="header">Sources</Text>
          <Text style={st.count}>{list.length || ""}</Text>
          <Pressable onPress={onClose} style={st.close} accessibilityRole="button" accessibilityLabel="Close"><Icon name="x" size={22} /></Pressable>
        </View>
        {question ? (
          <View style={st.subWrap}><Text style={st.sub} numberOfLines={2}>Cited in the answer to “{question.trim()}”</Text></View>
        ) : <View style={st.rule} />}
        <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: 24 }}>
          {list.map((s, i) => {
            const n = sourceNumber(s, i);
            const identity = sourceIdentity(s, i);
            const focused = identity === focus;
            const excerpt = String(s.excerpt || "").trim().slice(0, EXCERPT_MAX);
            const full = open[identity] || focused;
            // A long passage shows six lines until Show all. While cut it is
            // not selectable: Android can drop the "…" of a selectable Text
            // cut to a number of lines (reported against React Native's
            // selectable TextView), so the cut would not show. The iPhone's
            // text view does show it; one rule keeps the two phones alike.
            // Selecting is for the whole passage, which Show all opens. A
            // short one (280 characters or fewer) is shown whole and
            // selectable from the start, so nothing is cut without Show all.
            const cut = !full && excerpt.length > EXCERPT_CUT;
            const badges = sourceBadges(s);
            const meta = sourceMeta(s, isAdmin);
            return (
              <View key={`${identity}-${i}`} style={[st.block, focused && st.focused]} testID={focused ? "source-focused" : `source-${n}`}
                onLayout={focused ? (e) => { const y = e.nativeEvent.layout.y; setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, y - 8), animated: false }), 60); } : undefined}>
                {focused ? <View style={st.bar} /> : null}
                <View style={st.top}>
                  <View style={[st.num, focused && { backgroundColor: colors.card }]}><Text style={st.numText}>{n}</Text></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    {isPubMedSource(s) ? <Paper source={s} /> : (
                      <Text style={st.title} numberOfLines={full ? undefined : 2}>{s.title || s.resource || "Source"}</Text>
                    )}
                    {meta ? <Text style={st.meta}>{meta}</Text> : null}
                  </View>
                </View>
                <View style={st.bottom}>
                  {badges.length ? (
                    <View style={st.badges}>
                      {badges.map((b) => <Text key={b} style={[st.badge, focused && { backgroundColor: colors.card }]}>{b}</Text>)}
                    </View>
                  ) : null}
                  {excerpt ? <ReadingText selectable={!cut} style={st.excerpt} numberOfLines={cut ? 6 : undefined}>{excerpt}</ReadingText> : null}
                  {cut ? (
                    <Pressable onPress={() => setOpen((o) => ({ ...o, [identity]: true }))} hitSlop={8} style={st.more} accessibilityRole="button" accessibilityLabel="Show all">
                      <Text style={st.moreText}>Show all</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })}
          {sources && !sources.length ? <Text style={st.empty}>This answer has no sources listed.</Text> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

// A PubMed paper's heading: its Vancouver reference, then "PMID: n", which
// opens the paper's PubMed page in the browser.
function Paper({ source }: { source: Source }) {
  const url = paperUrl(source);
  return (
    <ReadingText selectable style={st.paper} testID="source-paper">
      {paperCitation(source)}
      {source.pmid ? " PMID: " : null}
      {source.pmid ? (
        <ReadingText style={url ? st.pmid : undefined} accessibilityRole={url ? "link" : undefined}
          onPress={url ? () => { Linking.openURL(url).catch(() => {}); } : undefined}>{source.pmid}</ReadingText>
      ) : null}
    </ReadingText>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 52, paddingLeft: 16, paddingRight: 4, paddingTop: 4 },
  h1: { color: colors.ink, fontSize: 18, fontWeight: "700" },
  count: { flex: 1, color: colors.muted, fontSize: 17 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  subWrap: { paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  sub: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  rule: { height: 1, backgroundColor: colors.hairline },
  block: { padding: 16, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  focused: { backgroundColor: colors.brandSoft },
  bar: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.primary },
  top: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  num: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", marginTop: -1 },
  numText: { color: colors.secondary, fontSize: 12, fontWeight: "700" },
  title: { color: colors.ink, fontSize: 16, lineHeight: 21, fontWeight: "600" },
  meta: { color: colors.muted, fontSize: 13, marginTop: 4 },
  paper: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  pmid: { color: colors.primary, textDecorationLine: "underline" },
  bottom: { paddingLeft: 32 },
  badges: { flexDirection: "row", gap: 6, marginTop: 8 },
  badge: { color: colors.secondary, backgroundColor: colors.fill, fontSize: 11.5, fontWeight: "600", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: "hidden" },
  excerpt: { color: colors.secondary, fontSize: 14.5, lineHeight: 22, marginTop: 8 },
  more: { minHeight: 32, justifyContent: "center", alignSelf: "flex-start" },
  moreText: { color: colors.primary, fontSize: 14, fontWeight: "600" },
  empty: { color: colors.muted, fontSize: 14.5, padding: 16 },
});
