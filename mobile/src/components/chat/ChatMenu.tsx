// A sheet of actions for one chat, headed with its name: the header's ⋯
// (Rename, Pin / Unpin, Delete) or a drawer row's long-press (with Export
// PDF too). The choice runs once the sheet has gone: an iPhone won't show
// the dialog it opens over a sheet that is still closing.
import { useRef } from "react";
import { Platform } from "react-native";

import { Sheet } from "../Sheet";
import { MenuRow, MenuTitle } from "./MenuRow";
import type { ChatItemKey, MenuItem } from "./menus";

export function ChatMenu({ open, title, items, onChoose, onClose }: {
  open: boolean; title: string; items: (MenuItem & { key: ChatItemKey })[];
  onChoose: (key: ChatItemKey) => void; onClose: () => void;
}) {
  const chosen = useRef<ChatItemKey | null>(null);
  const choose = (key: ChatItemKey) => {
    onClose();
    if (Platform.OS === "ios") chosen.current = key;
    else onChoose(key);
  };
  return (
    <Sheet open={open} onClose={onClose} grabber closeLabel="Close chat options" testID="chat-menu"
      onDismiss={() => { const key = chosen.current; chosen.current = null; if (key) onChoose(key); }}>
      <MenuTitle text={title} />
      {items.map((item) => <MenuRow key={item.key} item={item} onPress={() => choose(item.key)} />)}
    </Sheet>
  );
}
