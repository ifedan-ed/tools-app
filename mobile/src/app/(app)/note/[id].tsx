// One personal note, edited as on the website: its title and the rich text
// in the website's own editor (bold, headings, lists, quotes, code, links).
// Saving works offline: the change waits on the phone and is sent in order.
// A note can be dictated: the server writes it from the speech, as the
// website's voice note does, replacing the title and the text. A dictation
// cut off by the app being swiped away or killed is not lost: it goes into
// Scribe's list at the next launch, as one that could not be sent does
// (lib/useDictation.ts `survives`); the note is left as it was saved.
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header, HeaderButton } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { KeyboardRoom } from "@/components/KeyboardRoom";
import { NoteEditor } from "@/components/NoteEditor";
import { ErrorBox, Loading, tap, useToast } from "@/components/ui";
import { api } from "@/lib/api";
import { dictateAsked } from "@/lib/dictation";
import { clock, when } from "@/lib/format";
import { htmlToText } from "@/lib/html";
import type { NoteEditorHandle } from "@/lib/noteEditor";
import { drop as dropWaiting, send as sendLater } from "@/lib/outbox";
import { colors } from "@/lib/theme";
import type { Note } from "@/lib/types";
import { useDictation } from "@/lib/useDictation";

export default function NoteScreen() {
  const { id, dictate } = useLocalSearchParams<{ id: string; dictate?: string }>();
  const isNew = id === "new";
  const qc = useQueryClient();
  const cached = (qc.getQueryData<Note[]>(["notes"]) || []).find((n) => String(n.id) === id);
  const q = useQuery({ queryKey: ["note", id], queryFn: () => api.get<{ note: Note }>(`/notes/${id}`).then((r) => r.note), enabled: !isNew && Number(id) > 0, initialData: cached });
  if (isNew) return <Editor startDictating={dictateAsked(dictate)} />;
  if (!q.data) {
    return (
      <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
        <Header title="Note" />
        {q.error ? <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} /> : <Loading />}
      </SafeAreaView>
    );
  }
  return <Editor note={q.data} key={q.data.id} />;
}

function Editor({ note, startDictating }: { note?: Note; startDictating?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState(note?.title || "");
  const body = useRef(note?.body || "");
  const [changed, setChanged] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [writing, setWriting] = useState(false);
  const editor = useRef<NoteEditorHandle>(null);
  const started = useRef(false);
  // The copy in the editor. A newer one from the server (an edit on the web)
  // takes its place only while nothing here is unsaved: a refresh never
  // throws away what is being typed.
  const [shown, setShown] = useState(note);
  if (note && shown && !changed && (note.title !== shown.title || note.body !== shown.body)) {
    setShown(note);
    setTitle(note.title || "");
  }
  useEffect(() => { body.current = shown?.body || ""; }, [shown]);

  const dictation = useDictation(async (transcript) => {
    setWriting(true);
    try {
      const made = await api.post<{ title: string; body: string }>("/notes/from-voice", { transcript });
      setTitle(made.title || "Voice note");
      body.current = made.body || "";
      editor.current?.setContent(made.body || "");
      setChanged(true);
    } catch (e: any) {
      toast(e?.message || "The note could not be written", { error: true });
    } finally { setWriting(false); }
  }, (msg) => toast(msg, { error: true }), { module: "notes", what: "dictating a note", survives: true });

  const save = async () => {
    // What the editor holds this moment, so the last keystroke is in it.
    const html = (await editor.current?.getBody().catch(() => null)) ?? body.current;
    body.current = html;
    const t = title.trim() || htmlToText(html).trim().split("\n")[0].slice(0, 80);
    if (!t) { toast("Give the note a title", { error: true }); return; }
    const now = new Date().toISOString();
    if (note) {
      qc.setQueryData<Note[]>(["notes"], (list) => (list || []).map((n) => (n.id === note.id ? { ...n, title: t, body: html, updated_at: now } : n)));
      qc.setQueryData(["note", String(note.id)], { ...note, title: t, body: html, updated_at: now });
      // A note still waiting to reach the server (a stand-in id) is its
      // waiting create, which now carries this text: no second note is made.
      if (note.id > 0) sendLater("PUT", `/notes/${note.id}`, { title: t, body: html }, { key: `note:${note.id}`, label: "Save note" });
      else sendLater("POST", "/notes", { title: t, body: html }, { key: `note-new:${note.id}`, label: "New note" });
    } else {
      // Shown at once with a stand-in id; the list is refreshed from the
      // server once the new note has reached it.
      const temp: Note = { id: -Date.now(), title: t, body: html, created_at: now, updated_at: now };
      qc.setQueryData<Note[]>(["notes"], (list) => [temp, ...(list || [])]);
      sendLater("POST", "/notes", { title: t, body: html }, { key: `note-new:${temp.id}`, label: "New note" });
    }
    toast("Note saved");
    router.back();
  };

  const trash = () => {
    if (!note) return;
    qc.setQueryData<Note[]>(["notes"], (list) => (list || []).filter((n) => n.id !== note.id));
    if (note.id > 0) sendLater("DELETE", `/notes/${note.id}`, undefined, { label: "Move note to trash" });
    else dropWaiting(`note-new:${note.id}`);
    qc.invalidateQueries({ queryKey: ["notes-trash"] });
    toast("Moved to trash");
    router.back();
  };

  const listening = dictation.state === "recording";
  const busy = dictation.state === "transcribing" || writing;

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.card }}>
      <Header title={note ? "Note" : "New note"} right={
        <>
          {!listening && !busy ? <HeaderButton icon="mic" label="Dictate" onPress={() => { tap(); dictation.start(); }} /> : null}
          {note && note.id > 0 ? <HeaderButton icon="trash" label="Move to trash" onPress={() => setConfirm(true)} /> : null}
          <HeaderButton icon="check" label="Save" onPress={save} color={colors.primary} />
        </>
      } />
      {listening || busy ? (
        <View style={st.voice} accessibilityLiveRegion="polite">
          {listening ? <View style={st.dot} /> : <ActivityIndicator color={colors.primary} />}
          <Text style={st.voiceText}>{listening ? `Listening… ${clock(dictation.ms)}` : writing ? "Writing the note…" : "Writing down what you said…"}</Text>
          {listening ? (
            <Pressable onPress={() => dictation.finish()} style={st.voiceBtn} accessibilityRole="button" accessibilityLabel="Stop dictating">
              <Icon name="stop" size={16} color="#fff" /><Text style={st.voiceBtnText}>Stop</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {confirm && note ? (
        <View style={st.confirm}>
          <Text style={st.confirmText}>Move “{note.title}” to trash?</Text>
          <Pressable onPress={() => setConfirm(false)} style={st.confirmBtn} accessibilityRole="button"><Text style={st.keep}>Keep</Text></Pressable>
          <Pressable onPress={trash} style={[st.confirmBtn, st.danger]} accessibilityRole="button"><Text style={st.trashText}>Move to trash</Text></Pressable>
        </View>
      ) : null}
      <KeyboardRoom>
        <TextInput style={st.title} value={title} onChangeText={(t) => { setTitle(t); setChanged(true); }} placeholder="Title" placeholderTextColor={colors.subtle}
          accessibilityLabel="Title" returnKeyType="next" />
        {note ? <Text style={st.meta}>{note.id > 0 ? `${changed ? "Not saved yet · " : ""}Changed ${when(note.updated_at)}` : "Waiting to sync"}</Text> : null}
        <View style={{ flex: 1 }}>
          <NoteEditor key={shown?.updated_at} ref={editor} initial={shown?.body || ""} focus={!note && !startDictating}
            onMessage={(m) => {
              if (m.type === "change") { body.current = m.body; setChanged(true); }
              if (m.type === "ready" && startDictating && !started.current) { started.current = true; dictation.start(); }
            }} />
        </View>
      </KeyboardRoom>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  title: { fontSize: 20, fontWeight: "800", color: colors.text, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  meta: { color: colors.muted, fontSize: 13, paddingHorizontal: 16, paddingBottom: 6 },
  voice: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.primarySoft, borderBottomWidth: 1, borderBottomColor: colors.border },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  voiceText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: "600" },
  voiceBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.danger, borderRadius: 999, paddingHorizontal: 14, height: 36 },
  voiceBtnText: { color: "#fff", fontWeight: "800", fontSize: 14 },
  confirm: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.dangerSoft, borderBottomWidth: 1, borderBottomColor: colors.dangerBd },
  confirmText: { flexBasis: "100%", color: colors.dangerFg, fontSize: 15, fontWeight: "600" },
  confirmBtn: { paddingHorizontal: 14, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  danger: { backgroundColor: colors.danger, borderColor: colors.danger },
  keep: { color: colors.text, fontWeight: "700" },
  trashText: { color: "#fff", fontWeight: "800" },
});
