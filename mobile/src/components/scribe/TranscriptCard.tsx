// The transcript, under the website's title for the type ("Transcript",
// "Dictation", "Input", "Encounter Recording / Dictation"): editable at any
// time, with Clear (asked first) and how many words it has. There is no live
// transcript: while recording it says the transcript appears after Stop, and
// a note typed meanwhile ("Add a note to the transcript") is added under
// "Clinician notes:" once the transcript is in. Once stopped, while the
// recording is sent and transcribed, it says the transcript appears when it's
// ready, with the note typed shown as it will be added. A note typed that has
// no transcript to go under (the transcription failed, the recording was
// discarded) stays in sight and is added when the note is written.
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { clock } from "@/lib/format";
import { noteType } from "@/lib/noteTypes";
import type { Draft } from "@/lib/scribe/drafts";
import { colors } from "@/lib/theme";
import { Confirm } from "../Confirm";
import { tap } from "../ui";
import { sc } from "./styles";

export type TranscriptHandle = { focus: () => void };

export const words = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

/** "recording": recording or paused; "processing": stopped, being saved, sent or transcribed; null: neither. */
export type TranscriptPhase = "recording" | "processing" | "unsaved" | null;

export const TranscriptCard = forwardRef<TranscriptHandle, {
  draft: Draft; phase: TranscriptPhase; onText: (t: string) => void; onNotes: (t: string) => void; autoFocus?: boolean; title?: string; placeholder?: string;
}>(function TranscriptCard({ draft, phase, onText, onNotes, autoFocus, title, placeholder }, ref) {
  const waiting = phase != null;
  const def = noteType(draft.type);
  const box = useRef<TextInput>(null);
  const [clearing, setClearing] = useState(false);
  const [focused, setFocused] = useState(false);
  useImperativeHandle(ref, () => ({ focus: () => box.current?.focus() }));
  const recordedMs = draft.recorded.reduce((sum, r) => sum + r.durationMs, 0);
  const n = words(draft.transcript);
  return (
    <View style={sc.card} testID="transcript-card">
      <View style={sc.cardHead}>
        <Text style={sc.title}>{title || def.transcriptTitle}</Text>
        {draft.transcript.trim() ? (
          <Pressable onPress={() => { tap(); setClearing(true); }} style={st.clear} accessibilityRole="button" accessibilityLabel="Clear the transcript">
            <Text style={st.clearText}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      {waiting && !draft.transcript.trim() ? (
        <Text style={st.waiting}>{phase === "unsaved" ? "Save the recording to start transcription." : phase === "recording" ? "The transcript appears here after you stop." : "The transcript appears here when it\u2019s ready."}</Text>
      ) : (
        <TextInput ref={box} style={[sc.box, focused && sc.fieldFocused]} value={draft.transcript} onChangeText={onText} multiline autoFocus={autoFocus}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} testID="encounter-transcript"
          placeholder={placeholder || def.transcriptPlaceholder} placeholderTextColor={colors.subtle} accessibilityLabel={`${title || def.transcriptTitle}`} />
      )}
      {phase === "processing" || phase === "unsaved" ? (
        draft.clinicianNotes.trim() ? <Text style={st.notesText}>Clinician notes: {draft.clinicianNotes.trim()}</Text> : null
      ) : phase === "recording" ? (
        <>
          <Text style={sc.label}>Add a note to the transcript</Text>
          <TextInput style={[sc.field, st.notes]} value={draft.clinicianNotes} onChangeText={onNotes} multiline
            placeholder="e.g., weight 14.2 kg, TMs clear" placeholderTextColor={colors.subtle} accessibilityLabel="Add a note to the transcript" />
          <Text style={sc.meta}>Added under “Clinician notes:” after the transcript.</Text>
        </>
      ) : (
        <>
          <Text style={sc.meta}>{`${n.toLocaleString()} ${n === 1 ? "word" : "words"}`}{recordedMs ? ` · ${clock(recordedMs)} recorded` : ""}</Text>
          {draft.clinicianNotes.trim() ? (
            // Typed while recording, with no transcript to go under yet (the transcription failed, or the
            // recording was discarded): kept in sight, saved with the note, and added when it is written.
            <>
              <Text style={sc.label}>Clinician notes</Text>
              <TextInput style={[sc.field, st.notes]} value={draft.clinicianNotes} onChangeText={onNotes} multiline
                placeholderTextColor={colors.subtle} accessibilityLabel="Clinician notes" />
              <Text style={sc.meta}>Added under “Clinician notes:” when the note is written.</Text>
            </>
          ) : null}
        </>
      )}
      <Confirm open={clearing} title="Clear the transcript?" confirmLabel="Clear" destructive
        onCancel={() => setClearing(false)} onConfirm={() => { setClearing(false); onText(""); }} />
    </View>
  );
});

const st = StyleSheet.create({
  clear: { minHeight: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  clearText: { color: colors.text, fontSize: 14, fontWeight: "700" },
  waiting: { color: colors.muted, fontSize: 14.5, lineHeight: 20 },
  notesText: { color: colors.text, fontSize: 14.5, lineHeight: 20 },
  notes: { minHeight: 44, paddingTop: 11, paddingBottom: 11, textAlignVertical: "top" },
});
