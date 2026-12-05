// The browser build: there is no native view, and asking Expo for one
// (requireNativeView, native.ts) reports an error on the page as the bundle
// loads. The apps draw reading text with React Native's Text in the browser
// (their ReadingText), so this is never drawn; drawn anyway, it says why.
import type { ComponentType } from "react";

import type { NativeProps } from "./native";

export const NativeRichText: ComponentType<NativeProps> = () => {
  throw new Error("RichText: the browser build has no native text view; draw React Native's Text there");
};
