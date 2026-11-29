// A row's menu (long press): Open, Copy note, Share, Rename (in place, with
// Save name), Use transcript in another note, and Delete encounter — or, for
// a recording not yet transcribed, Delete recording; a failed transcription
// first offers Try again and Use server backup. Deleting asks first.
import { useState } from "react";
import { Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useQueryClient } from "@tanstack/react-query";

import { noteType, type TypeId } from "@/lib/noteTypes";
import type { SavedEncounter } from "@/lib/notekit/requests";
import { send as sendLater } from "@/lib/outbox";
import { retryRecording } from "@/lib/recordings";
import { rescueRecording } from "@/lib/scribe/backups";
import { getDraft } from "@/lib/scribe/drafts";
import type { Row } from "@/lib/scribe/groups";
import { deleteEncounter, draftForEncounter, editDraft, saveNow } from "@/lib/scribe/save";
import { logCopy } from "@/lib/scribe/write";
import { colors } from "@/lib/theme";
import { Confirm } from "../Confirm";
import { Icon, type IconName } from "../Icon";
import { Sheet } from "../Sheet";
import { Button, tap, useToast } from "../ui";
import { NoteTypeSheet } from "./NoteTypeSheet";
import { sc } from "./styles";

export function RowMenu({ row, onClose, onOpen, onAnother, onChanged }: {
  row: Row | null; onClose: () => void; onOpen: (row: Row) => void;
  onAnother: (row: Row, type: TypeId, variant?: string) => void; onChanged: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [another, setAnother] = useState<Row | null>(null);
  const state = row?.item?.state;
  const failed = state?.k === "failed" ? state : null;
  const unsent = !!row?.item && !row.item.draft.transcript.trim() && !row.item.draft.encounterId && !!row.item.recordings.length;
  // A row from the server alone is fetched into a draft first (its full note and transcript).
  const draftOf = async (r: Row) => (r.draftId ? getDraft(r.draftId) : r.encounterId ? await draftForEncounter(r.encounterId) : undefined);
  const close = () => { setRenaming(null); onClose(); };
  const act = (fn: (r: Row) => Promise<void> | void) => async () => {
    const r = row;
    if (!r) return;
    close();
    try { await fn(r); } catch (e: any) { toast(e?.message || "That didn't work", { error: true }); }
  };
  const hasNote = !!(row?.item?.draft.note.trim() || row?.encounter?.note_preview);
  const hasTranscript = !!(row?.item?.draft.transcript.trim() || row?.encounter?.transcript_preview);
  return (
    <>
      <Sheet open={!!row} title={row?.title || ""} onClose={close}>
        {renaming != null ? (
          <View style={st.rename}>
            <TextInput style={sc.field} value={renaming} onChangeText={setRenaming} autoFocus placeholder={noteType(row?.type).labelPlaceholder}
              placeholderTextColor={colors.subtle} accessibilityLabel="Patient label" />
            <Button kind="primary" label="Save name" icon="check" disabled={!renaming.trim()} onPress={act(async (r) => {
              const d = await draftOf(r);
              if (!d) return;
              editDraft(d.id, { label: renaming.trim(), labelTaken: undefined });
              await saveNow(d.id);
              onChanged();
            })} />
          </View>
        ) : (
          <View style={{ paddingVertical: 6 }}>
            {failed ? <MenuRow icon="refresh" label="Try again" onPress={act(() => retryRecording(failed.recId))} /> : null}
            {failed?.backupId ? <MenuRow icon="download" label="Use server backup" onPress={act(() => rescueRecording(failed.recId))} /> : null}
            <MenuRow icon="right" label="Open" onPress={act((r) => onOpen(r))} />
            {hasNote ? <MenuRow icon="copy" label="Copy note" onPress={act(async (r) => {
              const d = await draftOf(r);
              if (!d?.note.trim()) return;
              await Clipboard.setStringAsync(d.note.trim());
              logCopy(d);
              toast("Note copied");
            })} /> : null}
            <MenuRow icon="share" label="Share" onPress={act(async (r) => {
              const d = await draftOf(r);
              if (d) await Share.share({ message: d.note || d.transcript });
            })} />
            <MenuRow icon="edit" label="Rename" onPress={() => setRenaming(row?.item?.draft.label || row?.encounter?.label || "")} />
            {hasTranscript ? <MenuRow icon="note" label="Use transcript in another note" onPress={() => { const r = row; close(); setAnother(r); }} /> : null}
            <View style={st.hr} />
            <MenuRow icon="trash" danger label={unsent ? "Delete recording" : "Delete encounter"} onPress={() => { const r = row; close(); setDeleting(r); }} />
          </View>
        )}
      </Sheet>
      <NoteTypeSheet open={!!another} onClose={() => setAnother(null)} title="Use transcript in another note" only={(t) => !!noteType(t).kind}
        onChoose={(t, v) => { if (another) onAnother(another, t, v); }} />
      <Confirm open={!!deleting} destructive
        title={deleting && unsentOf(deleting) ? "Delete this recording?" : "Delete this encounter?"}
        message={deleting && unsentOf(deleting) ? "It hasn't been transcribed." : "It's deleted here and on the website."}
        confirmLabel="Delete for good" onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          const r = deleting;
          setDeleting(null);
          if (!r) return;
          // Through the queue, so it goes when offline too. A recording running for it is stopped and
          // thrown away, and its recordings on the phone deleted, with it (forgetDraft).
          if (r.draftId) await deleteEncounter(r.draftId);
          else if (r.encounterId) await sendLater("DELETE", `/encounters/saved/${r.encounterId}`, undefined, { label: "Delete encounter" });
          if (r.encounterId) qc.setQueryData<SavedEncounter[]>(["encounters"], (list) => (list || []).filter((e) => e.id !== r.encounterId));
          onChanged();
        }} />
    </>
  );
}

const unsentOf = (r: Row) => !!r.item && !r.item.draft.transcript.trim() && !r.item.draft.encounterId && !!r.item.recordings.length;

function MenuRow({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [sc.sheetRow, pressed && { backgroundColor: colors.bg }]} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={22} color={danger ? "#dc2626" : colors.text} />
      <Text style={[sc.sheetText, danger && sc.danger]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  rename: { padding: 16, gap: 12 },
  hr: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: 18, marginVertical: 4 },
});
