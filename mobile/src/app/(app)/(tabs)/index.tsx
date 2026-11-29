// The Assistant tab is the chat itself (components/chat/ChatScreen.tsx): the
// open chat fills the tab, ☰ (or a swipe from the left edge) opens the
// chats, ✎ starts a new one, and the tab bar stays below.
import { ChatScreen } from "@/components/chat/ChatScreen";

export default function Assistant() {
  return <ChatScreen />;
}
