// One Bedside area: the web's own section, opened with the weight from the
// Bedside screen. Pathway pictures open full screen here.
import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { BedsideFrame } from "@/components/BedsideFrame";
import { num } from "@/components/calc";
import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { tap } from "@/components/ui";
import { AREAS, PICTURES, bedsidePage, bedsideWeight, type BedsideMessage } from "@/lib/bedside";
import { colors } from "@/lib/theme";

export default function BedsideArea() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const area = AREAS.find((a) => a.key === section) || AREAS[0];
  const kg = num(bedsideWeight.get());
  const html = useMemo(() => bedsidePage(area.key, kg && kg > 0 ? kg : null), [area.key, kg]);
  const [picture, setPicture] = useState<{ src: string; title: string } | null>(null);

  const onMessage = (msg: BedsideMessage) => {
    if (msg.type === "image" && PICTURES[msg.src]) setPicture({ src: msg.src, title: msg.title });
    else if (msg.type === "error") console.warn("[bedside]", area.key, msg.message);
  };

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={area.title} right={kg && kg > 0 ? <Text style={st.kg}>{kg} kg</Text> : null} />
      <BedsideFrame html={html} onMessage={onMessage} />
      <Picture picture={picture} onClose={() => setPicture(null)} />
    </SafeAreaView>
  );
}

// A pathway picture across the screen; Zoom doubles it for reading, scrolling both ways.
function Picture({ picture, onClose }: { picture: { src: string; title: string } | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const width = useWindowDimensions().width - insets.left - insets.right;
  const [zoom, setZoom] = useState(false);
  const source = picture ? PICTURES[picture.src] : null;
  const [ratio, setRatio] = useState(1.4);
  const w = zoom ? width * 2.4 : width;
  return (
    <Modal visible={!!source} animationType="fade" onRequestClose={() => { setZoom(false); onClose(); }} supportedOrientations={["portrait", "landscape"]}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#0b1220" }}>
        <View style={st.bar}>
          <Text style={st.barTitle} numberOfLines={1}>{picture?.title || ""}</Text>
          <Pressable onPress={() => { tap(); setZoom((z) => !z); }} style={st.barBtn} accessibilityLabel={zoom ? "Fit to screen" : "Zoom in"} hitSlop={6}>
            <Icon name={zoom ? "grid" : "search"} size={22} color="#fff" />
          </Pressable>
          <Pressable onPress={() => { setZoom(false); onClose(); }} style={st.barBtn} accessibilityLabel="Close" hitSlop={6}>
            <Icon name="x" size={24} color="#fff" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} maximumZoomScale={3} minimumZoomScale={1}>
          <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, alignItems: "flex-start" }} scrollEnabled={zoom}>
            {source ? (
              <Image source={source} style={{ width: w, height: w * ratio, backgroundColor: "#fff" }} contentFit="contain"
                onLoad={(e) => { if (e.source.width) setRatio(e.source.height / e.source.width); }} accessibilityLabel={picture?.title} />
            ) : null}
          </ScrollView>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  kg: { color: colors.primaryDark, fontWeight: "800", fontSize: 15, paddingHorizontal: 10, fontVariant: ["tabular-nums"] },
  bar: { flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 16, paddingRight: 6, paddingVertical: 4 },
  barTitle: { flex: 1, color: "#fff", fontSize: 16, fontWeight: "700" },
  barBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
