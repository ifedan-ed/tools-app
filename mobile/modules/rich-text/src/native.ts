// The native view, on its own so a test can stand in for it (a test has no
// native side; the app's jest.setup.js replaces this file).
import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

import type { NativeParagraph } from "./types";

export type NativeProps = {
  paragraph: NativeParagraph;
  selectable: boolean;
  header: boolean;
  onLinkPress?: (e: NativeSyntheticEvent<{ id: string }>) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export const NativeRichText: ComponentType<NativeProps> = requireNativeView("RichText");
