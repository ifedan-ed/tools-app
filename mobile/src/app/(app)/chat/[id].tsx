// Old links to a chat — /chat/<id>, and /chat/new?q=… from outside the app —
// open it in the Assistant tab, where the chat now lives. A question from a
// link waits in the box until it is sent. Back to the tab already beneath
// (dismissTo), never a second copy of it on top.
import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";

export default function ChatLink() {
  const { id, q } = useLocalSearchParams<{ id: string; q?: string }>();
  useEffect(() => {
    router.dismissTo({ pathname: "/", params: { chat: id || "new", ...(q ? { q } : {}) } });
  }, [id, q]);
  return null;
}
