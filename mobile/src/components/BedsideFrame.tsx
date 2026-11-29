// The Bedside page in a web view (the browser build has its own,
// BedsideFrame.web.tsx). The page is the app's own copy; it never leaves it.
import { WebView } from "react-native-webview";

import type { BedsideMessage } from "@/lib/bedside";
import { colors } from "@/lib/theme";

export function BedsideFrame({ html, onMessage }: { html: string; onMessage: (msg: BedsideMessage) => void }) {
  return (
    <WebView
      originWhitelist={["*"]}
      source={{ html }}
      style={{ flex: 1, backgroundColor: colors.bg }}
      onMessage={(e) => {
        try { onMessage(JSON.parse(e.nativeEvent.data)); } catch { /* not ours */ }
      }}
      // The page has no links; nothing else may load in its place.
      onShouldStartLoadWithRequest={(req) => req.url === "about:blank" || req.url.startsWith("data:")}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      allowsLinkPreview={false}
      overScrollMode="never"
    />
  );
}
