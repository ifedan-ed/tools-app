// Rename, Pin / Unpin, Export PDF and Delete for one chat, from the header's
// ⋯ or a drawer row: the same rules wherever they are asked from. Rename,
// pin and delete show at once and go through the offline outbox
// (lib/outbox.ts), as before. Delete asks first ("Delete chat?") and stops
// the chat's answer if it is still being written. Export PDF has the
// server typeset the chat (lib/chatExport.ts) and says why when it cannot.
//
// The dialogs are drawn wherever `dialogs` is placed — inside the drawer's
// own modal when it is asked from there, since an iPhone shows a dialog only
// above the modal it was opened from.
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { exportChatPdf } from "@/lib/chatExport";
import { fetchChat, savedMessages } from "@/lib/chats";
import { discardChat } from "@/lib/chatStreams";
import { send as sendLater } from "@/lib/outbox";
import type { ChatMessage, ChatSummary, ImageJob, SavedChat } from "@/lib/types";
import { Confirm } from "../Confirm";
import { useToast } from "../ui";
import { RenameDialog } from "./RenameDialog";

export type ChatRef = {
  id?: number;
  key?: string;
  title: string;
  pinned?: boolean;
  /** The messages, when they are at hand (the open chat); otherwise they are fetched for Export PDF. */
  messages?: ChatMessage[];
  generatedImageJobs?: ImageJob[];
};

export function useChatActions({ onRenamed, onPinned, onDeleted }: {
  onRenamed?: (chat: ChatRef, title: string) => void;
  onPinned?: (chat: ChatRef, pinned: boolean) => void;
  onDeleted?: (chat: ChatRef) => void;
} = {}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [renaming, setRenaming] = useState<ChatRef | null>(null);
  const [deleting, setDeleting] = useState<ChatRef | null>(null);

  const patchSummary = (id: number, change: Partial<ChatSummary>) =>
    qc.setQueryData<ChatSummary[]>(["chats"], (list) => (list || []).map((c) => (c.id === id ? { ...c, ...change } : c)));

  const rename = (chat: ChatRef, title: string) => {
    const clean = title.trim();
    if (!chat.id || !clean) return;
    patchSummary(chat.id, { title: clean });
    qc.setQueryData<SavedChat>(["chat", String(chat.id)], (c) => (c ? { ...c, title: clean } : c));
    sendLater("PATCH", `/clinical-assistant/chats/${chat.id}`, { title: clean }, { key: `chat-title:${chat.id}`, label: "Rename chat" });
    onRenamed?.(chat, clean);
  };

  const togglePin = (chat: ChatRef) => {
    if (!chat.id) return;
    const next = !chat.pinned;
    patchSummary(chat.id, { pinned: next });
    sendLater("PATCH", `/clinical-assistant/chats/${chat.id}`, { pinned: next }, { key: `chat-pin:${chat.id}`, label: next ? "Pin chat" : "Unpin chat" });
    onPinned?.(chat, next);
  };

  const remove = (chat: ChatRef) => {
    // An answer still being written stops first; one already on its way to
    // being saved as a new chat is deleted once it lands.
    discardChat({ key: chat.key, chatId: chat.id }, (id) => {
      sendLater("DELETE", `/clinical-assistant/chats/${id}`, undefined, { label: "Delete chat" });
      qc.invalidateQueries({ queryKey: ["chats"] });
    });
    if (chat.id) {
      qc.setQueryData<ChatSummary[]>(["chats"], (list) => (list || []).filter((c) => c.id !== chat.id));
      qc.removeQueries({ queryKey: ["chat", String(chat.id)] });
      sendLater("DELETE", `/clinical-assistant/chats/${chat.id}`, undefined, { label: "Delete chat" });
    }
    onDeleted?.(chat);
  };

  const exportPdf = async (chat: ChatRef) => {
    let messages = chat.messages;
    let images = chat.generatedImageJobs;
    if (!messages && chat.id) {
      try {
        const saved = await qc.fetchQuery({ queryKey: ["chat", String(chat.id)], queryFn: () => fetchChat(chat.id!), staleTime: 15_000 });
        messages = savedMessages(saved?.payload);
        images = saved?.payload?.generatedImageJobs;
      } catch (e: any) {
        toast(e?.message || "Couldn't open this chat", { error: true });
        return;
      }
    }
    const data = { title: chat.title, messages: messages || [], generatedImageJobs: images };
    try {
      await exportChatPdf(data);
    } catch (e: any) {
      toast(e?.message || "The PDF couldn't be made", { error: true });
    }
  };

  const ask = {
    rename: (chat: ChatRef) => setRenaming(chat),
    pin: togglePin,
    delete: (chat: ChatRef) => setDeleting(chat),
    exportPdf,
  };

  const dialogs: ReactNode = (
    <>
      <RenameDialog open={!!renaming} initial={renaming?.title || ""}
        onCancel={() => setRenaming(null)}
        onSave={(title) => { const c = renaming; setRenaming(null); if (c) rename(c, title); }} />
      <Confirm open={!!deleting} title="Delete chat?" message={deleting ? `“${deleting.title}” will be deleted for good.` : ""}
        confirmLabel="Delete" destructive
        onCancel={() => setDeleting(null)}
        onConfirm={() => { const c = deleting; setDeleting(null); if (c) remove(c); }} />
    </>
  );

  return { ask, dialogs, open: !!(renaming || deleting) };
}
