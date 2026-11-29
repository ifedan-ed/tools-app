// A code block in an answer, the same design as the website's: a header bar
// with the language and Copy (which says "Copied" for 1.5 s), over the code
// on a light background, scrolling sideways when a line is long.
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";

import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { tap } from "../ui";

/** How long Copy says "Copied": 1.5 s. */
export const COPIED_MS = 1500;

export function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    tap();
    await Clipboard.setStringAsync(code);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <View style={st.block}>
      <View style={st.head}>
        <Text style={st.lang} numberOfLines={1}>{language || "code"}</Text>
        <Pressable onPress={copy} hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }} style={st.copy} accessibilityRole="button"
          accessibilityLabel={copied ? "Copied" : "Copy code"} testID="code-copy">
          <Icon name={copied ? "check" : "copy"} size={14} color={colors.secondary} />
          <Text style={st.copyText} maxFontSizeMultiplier={1.3}>{copied ? "Copied" : "Copy"}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.body}>
        <Text style={st.code} selectable>{code}</Text>
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  block: { borderRadius: 12, borderWidth: 1, borderColor: colors.hairline, overflow: "hidden", marginBottom: 12, backgroundColor: colors.sidebar },
  head: { minHeight: 32, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, backgroundColor: colors.fill },
  lang: { flex: 1, color: colors.secondary, fontSize: 12.5 },
  copy: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 32 },
  copyText: { color: colors.secondary, fontSize: 12.5, fontWeight: "600" },
  body: { padding: 12 },
  code: { color: colors.text, fontSize: 14, lineHeight: 21, fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }) },
});
