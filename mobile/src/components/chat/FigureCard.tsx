// A figure the server drew for an answer (lib/figures.ts): its PNG for the
// app's colour scheme, the full width of the answer at the figure's own
// aspect ratio, in a rounded frame. The server draws the title (and any
// caption) into the picture itself, so no caption is repeated under it. A
// screen reader reads the title and the alt text. A tap opens it full screen in the chat's picture viewer, where it
// can be pinched or double-tapped to zoom (ImageViewer, ZoomableImage).
import { Image, Pressable, StyleSheet, useColorScheme, View } from "react-native";
import Constants from "expo-constants";

import { figureAspect, figureLabel, figureScheme, figureUri, type FigureScheme } from "@/lib/figures";
import { colors } from "@/lib/theme";
import type { Figure } from "@/lib/types";
import type { ViewedImage } from "../ImageViewer";
import { tap } from "../ui";

/** The scheme figures are shown in: the app's (app.json's userInterfaceStyle), the phone's only when the app follows it. */
export function useFigureScheme(): FigureScheme {
  const system = useColorScheme();
  return figureScheme(Constants.expoConfig?.userInterfaceStyle, system);
}

/** What the viewer is handed for a figure. */
export function viewedFigure(figure: Figure, scheme: FigureScheme): ViewedImage {
  return { uri: figureUri(figure, scheme), zoom: true, label: figureLabel(figure), closeLabel: "Close figure" };
}

export function FigureCard({ figure, onView, scheme: forced }: {
  figure: Figure; onView: (image: ViewedImage) => void;
  /** For tests and screenshots only; the app passes none. */
  scheme?: FigureScheme;
}) {
  const own = useFigureScheme();
  const scheme = forced ?? own;
  return (
    <View style={st.wrap} testID="figure">
      <Pressable
        onPress={() => { tap(); onView(viewedFigure(figure, scheme)); }}
        style={({ pressed }) => [st.frame, scheme === "dark" && st.frameDark, pressed && st.pressed]}
        accessibilityRole="imagebutton"
        accessibilityLabel={figureLabel(figure)}
        accessibilityHint="Opens the figure full screen"
        testID="figure-image"
      >
        <Image
          source={{ uri: figureUri(figure, scheme) }}
          style={[st.image, { aspectRatio: figureAspect(figure) }]}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { marginBottom: 14 },
  frame: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, overflow: "hidden", backgroundColor: colors.card },
  frameDark: { borderColor: "#2d333d", backgroundColor: "#16191e" },
  pressed: { opacity: 0.85 },
  image: { width: "100%" },
});
