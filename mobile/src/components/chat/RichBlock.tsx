// A Mermaid diagram, a Chart.js chart or display math in an answer, drawn
// in a small web view (react-native-webview, already in the app) by the
// website's own libraries, loaded from the server (richHtml.ts). White, a
// hairline, r12; it takes the height it draws at. A tap opens it full
// screen, with Share (the source). Offline, or if it can't be drawn (the
// libraries don't load, the source is wrong, or nothing comes back in 8 s),
// the raw code shows instead.
import { useEffect, useRef, useState } from "react";
import { Keyboard, Modal, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

import { serverUrl } from "@/lib/api";
import { useOnline } from "@/lib/net";
import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { tap } from "../ui";
import { CodeBlock } from "./CodeBlock";
import { richHtml, type RichKind } from "./richHtml";

/** How long a block may take to draw before the raw code shows: 8 s. */
export const RICH_TIMEOUT_MS = 8000;
const LABEL: Record<RichKind, string> = { mermaid: "Diagram", chart: "Chart", math: "Equation" };

export function RichBlock({ kind, source, language }: { kind: RichKind; source: string; language: string }) {
  const online = useOnline();
  const [height, setHeight] = useState(kind === "math" ? 64 : 220);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">("drawing");
  const [full, setFull] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    timer.current = setTimeout(() => setState((s) => (s === "drawing" ? "failed" : s)), RICH_TIMEOUT_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);
  if (!online || state === "failed") return <CodeBlock code={source} language={language || (kind === "math" ? "tex" : kind)} />;
  const html = richHtml(kind, source, serverUrl());
  const onMessage = (data: string) => {
    try {
      const msg = JSON.parse(data);
      if (msg?.error) setState("failed");
      else if (typeof msg?.height === "number") { setHeight(Math.max(40, Math.min(1200, msg.height))); setState("drawn"); }
    } catch { /* not ours */ }
  };
  const view = (h?: number) => (
    <WebView
      originWhitelist={["*"]}
      source={{ html, baseUrl: serverUrl() }}
      onMessage={(e) => onMessage(e.nativeEvent.data)}
      onError={() => setState("failed")}
      // The page draws itself and goes nowhere: a link inside it doesn't navigate.
      onShouldStartLoadWithRequest={(req) => req.url === "about:blank" || req.url.startsWith(serverUrl())}
      scrollEnabled={!h}
      // Nothing kept between blocks: no cookies or storage shared with the app's other web views.
      incognito
      style={{ height: h, backgroundColor: "#fff" }}
    />
  );
  return (
    <>
      {/* The keyboard goes down first, as for every view opened over the chat. */}
      <Pressable onPress={() => { tap(); Keyboard.dismiss(); setFull(true); }} style={st.box} accessibilityRole="imagebutton" accessibilityLabel={`${LABEL[kind]}, opens full screen`}>
        <View pointerEvents="none" style={{ height }}>{view(height)}</View>
      </Pressable>
      <Modal visible={full} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setFull(false)}>
        <SafeAreaView edges={["top", "bottom", "left", "right"]} style={{ flex: 1, backgroundColor: colors.card }}>
          <View style={st.head}>
            <Text style={st.title}>{LABEL[kind]}</Text>
            <Pressable onPress={() => Share.share({ message: source }).catch(() => {})} style={st.headBtn} accessibilityRole="button" accessibilityLabel="Share">
              <Icon name="share" size={22} color={colors.ink} />
            </Pressable>
            <Pressable onPress={() => setFull(false)} style={st.headBtn} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="x" size={22} color={colors.ink} />
            </Pressable>
          </View>
          <View style={{ flex: 1 }}>{view()}</View>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const st = StyleSheet.create({
  box: { borderRadius: 12, borderWidth: 1, borderColor: colors.hairline, overflow: "hidden", backgroundColor: "#fff", marginBottom: 12 },
  head: { flexDirection: "row", alignItems: "center", minHeight: 52, paddingLeft: 16, paddingRight: 4 },
  title: { flex: 1, color: colors.ink, fontSize: 17, fontWeight: "600" },
  headBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
