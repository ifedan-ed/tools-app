// Scribe's launcher, docked at the bottom of the list (its one raised
// element): the note chosen (tap: "Choose a note"), the type used before it
// as a one-tap chip (Also used), Dictation HPI's and SOAP Note's sub-choice,
// and the red capture button with the website's verb — one tap makes the
// note, starts the recorder and opens its page — beside "Paste or type".
// Hospital Course and Chart Review are written from earlier notes, so they get
// one blue New … button instead. It stays usable while another recording
// runs: starting saves that one first (lib/mic.ts).
//
// When the now-recording bar has something to show (a recording, a
// transcript to review, one failing or on its way), the bar *is* the dock's
// second row (spec 3.1, 5.1 rule 4): the screen keeps one raised element.
// The capture and Paste or type buttons then sit, compact, beside the note
// chosen; while a recording runs the sub-choice hides and a caption says
// there is one recording at a time.
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { noteType, useNoteChoice, variantOf, type TypeId } from "@/lib/noteTypes";
import { NowRecordingBar, useBarItems } from "../NowRecordingBar";
import { colors, page } from "@/lib/theme";
import { Icon } from "../Icon";
import { Segmented, tap } from "../ui";
import { NoteTypeSheet } from "./NoteTypeSheet";
import { TypeTile } from "./TypeTile";

export function Launcher({ onCapture, onType, onNew, holdsBar }: {
  onCapture: (type: TypeId, variant?: string) => void; onType: (type: TypeId, variant?: string) => void; onNew: (type: TypeId) => void;
  /** Scribe home is on screen: the now-recording bar is drawn here, as the second row. */
  holdsBar: boolean;
}) {
  const [choice, choose] = useNoteChoice();
  const top = useBarItems()[0];
  const bar = holdsBar && !!top;
  const live = bar && (top.state.k === "recording" || top.state.k === "paused" || top.state.k === "saving" || top.state.k === "unsaved");
  const [sheet, setSheet] = useState(false);
  const def = noteType(choice.type);
  const variant = variantOf(def.id, choice.variants[def.id]);
  const also = choice.previous && choice.previous !== def.id ? noteType(choice.previous) : null;
  return (
    <View style={st.dock} testID="launcher">
      <View style={st.row}>
        <Pressable onPress={() => { tap(); setSheet(true); }} style={st.selector} accessibilityRole="button" accessibilityLabel={`Note: ${def.name}. Change`}>
          <TypeTile type={def.id} size={32} />
          <Text style={st.selName}>{def.name}</Text>
          <Icon name="down" size={20} color={colors.muted} />
        </Pressable>
        {bar ? (
          // Compact beside the note chosen while the bar has the second row: starting still saves a recording going first.
          def.capture ? (
            <>
              <Pressable onPress={() => { tap(); onCapture(def.id, variant); }} style={({ pressed }) => [st.small, st.smallCapture, pressed && { opacity: 0.9 }]}
                accessibilityRole="button" accessibilityLabel={def.capture} testID="capture">
                <Icon name="mic" size={22} color="#fff" />
              </Pressable>
              <Pressable onPress={() => { tap(); onType(def.id, variant); }} style={({ pressed }) => [st.small, st.smallPaste, pressed && { opacity: 0.9 }]}
                accessibilityRole="button" accessibilityLabel="Paste or type">
                <Icon name="edit" size={20} color={colors.text} />
              </Pressable>
            </>
          ) : (
            <Pressable onPress={() => { tap(); onNew(def.id); }} style={({ pressed }) => [st.small, st.smallNew, pressed && { opacity: 0.9 }]}
              accessibilityRole="button" accessibilityLabel={def.newVerb || def.name} testID="capture">
              <Icon name="plus" size={22} color="#fff" />
            </Pressable>
          )
        ) : also ? (
          <Pressable onPress={() => { tap(); choose(also.id); }} style={st.also} accessibilityRole="button" accessibilityLabel={`Switch to ${also.name}`}>
            <Icon name={also.icon} size={16} color={colors.primary} />
            <Text style={st.alsoText}>{also.name}</Text>
          </Pressable>
        ) : null}
      </View>
      {live ? <Text style={st.caption}>{top.state.k === "unsaved" ? "Save this recording before starting another." : "One recording at a time — starting another saves this one."}</Text> : null}
      {def.variants && !live ? (
        <View style={page}>
          <Segmented value={variant || def.variants[0].id} onChange={(v) => choose(def.id, v)} options={def.variants.map((v) => [v.id, v.label, v.full])} compact />
        </View>
      ) : null}
      {bar ? <NowRecordingBar placement="launcher" /> : (
      <View style={st.row}>
        {def.capture ? (
          <>
            <Pressable onPress={() => { tap(); onCapture(def.id, variant); }} style={({ pressed }) => [st.capture, pressed && { opacity: 0.9 }]}
              accessibilityRole="button" accessibilityLabel={def.capture} testID="capture">
              <Icon name="mic" size={22} color="#fff" />
              <Text style={st.captureText}>{def.capture}</Text>
            </Pressable>
            <Pressable onPress={() => { tap(); onType(def.id, variant); }} style={({ pressed }) => [st.paste, pressed && { opacity: 0.9 }]}
              accessibilityRole="button" accessibilityLabel="Paste or type">
              <Icon name="edit" size={18} color={colors.text} />
              <Text style={st.pasteText}>Paste or type</Text>
            </Pressable>
          </>
        ) : (
          <Pressable onPress={() => { tap(); onNew(def.id); }} style={({ pressed }) => [st.newBtn, pressed && { opacity: 0.9 }]}
            accessibilityRole="button" accessibilityLabel={def.newVerb || def.name} testID="capture">
            <Icon name="plus" size={22} color="#fff" />
            <Text style={st.captureText}>{def.newVerb}</Text>
          </Pressable>
        )}
      </View>
      )}
      <NoteTypeSheet open={sheet} onClose={() => setSheet(false)} current={def.id} variants={choice.variants} onChoose={(t, v) => choose(t, v)} />
    </View>
  );
}

const st = StyleSheet.create({
  dock: {
    backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, gap: 10,
    shadowColor: "#111827", shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 8,
  },
  row: { ...page, flexDirection: "row", alignItems: "center", gap: 10 },
  selector: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8, paddingVertical: 6 },
  selName: { flex: 1, color: colors.text, fontSize: 16, fontWeight: "700" },
  also: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, maxWidth: "43%", paddingHorizontal: 8, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  alsoText: { flexShrink: 1, color: colors.text, fontSize: 14.5, fontWeight: "600" },
  capture: { flex: 1, minHeight: 56, borderRadius: 14, backgroundColor: colors.danger, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 6 },
  captureText: { flexShrink: 1, color: "#fff", fontSize: 17, fontWeight: "800", textAlign: "center" },
  paste: { width: "43%", maxWidth: 176, minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: colors.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, padding: 6 },
  pasteText: { flexShrink: 1, color: colors.text, fontSize: 15, fontWeight: "700", textAlign: "center" },
  small: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  smallCapture: { backgroundColor: colors.danger },
  smallPaste: { borderWidth: 1, borderColor: colors.border },
  smallNew: { backgroundColor: colors.primary },
  caption: { color: colors.muted, fontSize: 12.5, fontWeight: "600", marginTop: -4 },
  newBtn: { flex: 1, minHeight: 56, borderRadius: 14, backgroundColor: colors.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
});
