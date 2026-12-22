// Small shared pieces in Ped AI's style: buttons, chips, a segmented
// control, cards, section titles, empty and error states, and the toast that
// confirms a tap.
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";

import { colors, gutter, radius, shadow } from "@/lib/theme";
import { Icon, type IconName } from "./Icon";

export function tap() {
  Haptics.selectionAsync().catch(() => {});
}

/** A recording's moments, felt: a medium thump as it starts, success once it is saved or a
 * transcript is ready, a warning when the phone pauses it (a call). */
export function haptic(kind: "start" | "success" | "warning") {
  const done = kind === "start"
    ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    : Haptics.notificationAsync(kind === "success" ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
  done.catch(() => {});
}

type Kind = "primary" | "quiet" | "outline" | "danger" | "success";

const LOOK: Record<Kind, { box: ViewStyle; text: string }> = {
  primary: { box: { backgroundColor: colors.primary, borderColor: colors.primary }, text: colors.primaryFg },
  quiet: { box: { backgroundColor: colors.card, borderColor: colors.border }, text: colors.text },
  outline: { box: { backgroundColor: "transparent", borderColor: colors.primary }, text: colors.primary },
  danger: { box: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBd }, text: colors.danger },
  success: { box: { backgroundColor: colors.ok, borderColor: colors.ok }, text: "#ffffff" },
};

export function Button({ label, accessibilityLabel, icon, kind = "quiet", onPress, disabled, busy, small, lines = 1, style }: {
  label: string; icon?: IconName; kind?: Kind; onPress?: () => void; disabled?: boolean; busy?: boolean; small?: boolean;
  accessibilityLabel?: string;
  /** How many lines the label may take before it is cut (large text sizes). */
  lines?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const look = LOOK[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      disabled={disabled || busy}
      onPress={() => { tap(); onPress?.(); }}
      style={({ pressed }) => [st.btn, small && st.btnSmall, look.box, (disabled || busy) && { opacity: 0.55 }, pressed && { opacity: 0.85 }, style]}
    >
      {busy ? <ActivityIndicator color={look.text} /> : icon ? <Icon name={icon} size={small ? 18 : 20} color={look.text} /> : null}
      <Text style={[st.btnText, small && { fontSize: 14.5 }, lines > 1 && st.btnTextWraps, { color: look.text }]} numberOfLines={lines}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, on, icon, onPress, count }: { label: string; on?: boolean; icon?: IconName; onPress?: () => void; count?: number }) {
  return (
    <Pressable onPress={() => { tap(); onPress?.(); }} style={[st.chip, on && st.chipOn]} accessibilityRole="button" accessibilityState={{ selected: !!on }}>
      {icon ? <Icon name={icon} size={16} color={on ? colors.primary : colors.muted} /> : null}
      <Text style={[st.chipText, on && { color: colors.primary }]}>{label}</Text>
      {count != null ? <Text style={[st.chipCount, on && { color: colors.primary }]}>{count.toLocaleString()}</Text> : null}
    </Pressable>
  );
}

/** Options are [value, label], or [value, label, the words read out for it]. `clearable`: tapping the
 * chosen option again clears it (onChange("")), as choosing the website's "Select" does. Compact
 * note variants share space by label length and wrap at larger text sizes. */
export function Segmented<T extends string>({ value, options, onChange, clearable, style, compact }: {
  value: T; options: [T, string, string?][]; onChange: (v: T) => void; clearable?: boolean; style?: StyleProp<ViewStyle>; compact?: boolean;
}) {
  return (
    <View style={[st.seg, compact && st.segWrap, style]} accessibilityRole={compact ? "radiogroup" : undefined}>
      {options.map(([v, label, spoken]) => (
        <Pressable key={v} onPress={() => { if (v !== value) { tap(); onChange(v); } else if (clearable) { tap(); onChange("" as T); } }}
          style={[st.segBtn, compact ? st.segOption : st.segEqual, v === value && st.segOn]}
          accessibilityRole={compact ? "radio" : "button"} accessibilityLabel={spoken || label}
          accessibilityState={compact ? { checked: v === value } : { selected: v === value }}
          aria-checked={compact ? v === value : undefined}>
          <Text style={[st.segText, compact && st.segCompact, v === value && { color: colors.text }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress) {
    return <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.card, pressed && { opacity: 0.9 }, style]}>{children}</Pressable>;
  }
  return <View style={[st.card, style]}>{children}</View>;
}

export function SectionTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={st.sec}>
      <Text style={st.secTitle}>{title}</Text>
      {right}
    </View>
  );
}

export function Empty({ title, text, icon }: { title: string; text?: string; icon?: IconName }) {
  return (
    <View style={st.empty}>
      {icon ? <Icon name={icon} size={34} color={colors.subtle} /> : null}
      <Text style={st.emptyTitle}>{title}</Text>
      {text ? <Text style={st.emptyText}>{text}</Text> : null}
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={st.err}>
      <Text style={st.errText}>{message}</Text>
      {onRetry ? <Button small label="Try again" icon="refresh" onPress={onRetry} style={{ alignSelf: "flex-start", marginTop: 10 }} /> : null}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={{ padding: 40, alignItems: "center", gap: 10 }}>
      <ActivityIndicator color={colors.primary} />
      {label ? <Text style={{ color: colors.muted }}>{label}</Text> : null}
    </View>
  );
}

// --- toasts ----------------------------------------------------------------

type ToastOptions = { error?: boolean; bottom?: number };
type ToastFn = (message: string, opts?: ToastOptions) => void;
const ToastContext = createContext<ToastFn>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ text: string } & ToastOptions | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback<ToastFn>((text, opts) => {
    const next = { text, ...opts };
    setMsg(next);
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    timer.current = setTimeout(() => Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true })
      .start(() => setMsg((current) => current === next ? null : current)), opts?.error ? 4500 : 2800);
    if (opts?.error) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  }, [opacity]);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {msg ? (
        <Animated.View pointerEvents="none" style={[st.toast, msg.error && st.toastErr, { opacity, bottom: msg.bottom ?? 100 }]}>
          <Text accessibilityLiveRegion={msg.error ? "assertive" : "polite"} style={st.toastText}>{msg.text}</Text>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

export const st = StyleSheet.create({
  btn: { minHeight: 50, borderRadius: 12, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  btnSmall: { minHeight: 40, borderRadius: 10, paddingHorizontal: 12 },
  btnText: { fontSize: 16, fontWeight: "700" },
  btnTextWraps: { flexShrink: 1, textAlign: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, height: 38, paddingHorizontal: 13, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  chipText: { color: colors.muted, fontWeight: "600", fontSize: 14.5 },
  chipCount: { color: colors.subtle, fontWeight: "700", fontSize: 13 },
  seg: { flexDirection: "row", backgroundColor: "#e5e7eb", borderRadius: 12, padding: 3, gap: 3 },
  segBtn: { borderRadius: 9, alignItems: "center", justifyContent: "center" },
  segEqual: { flex: 1, height: 38 },
  segWrap: { flexWrap: "wrap" },
  segOption: { flexGrow: 1, flexShrink: 1, minWidth: 44, minHeight: 44, paddingVertical: 5, paddingHorizontal: 5 },
  segOn: { backgroundColor: colors.card, ...shadow },
  segText: { color: colors.muted, fontWeight: "700", fontSize: 14.5 },
  segCompact: { fontSize: 13, textAlign: "center" },
  card: { backgroundColor: colors.card, borderRadius: radius, borderWidth: 1, borderColor: colors.line, padding: 14, ...shadow },
  sec: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: gutter, marginTop: 22, marginBottom: 10 },
  secTitle: { color: colors.text, fontSize: 18, fontWeight: "800" },
  empty: { alignItems: "center", padding: 30, gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 17, fontWeight: "700", textAlign: "center" },
  emptyText: { color: colors.muted, fontSize: 14.5, textAlign: "center", lineHeight: 20 },
  err: { margin: gutter, padding: 14, borderRadius: 12, backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.dangerBd },
  errText: { color: colors.dangerFg, fontSize: 15 },
  toast: { position: "absolute", left: 20, right: 20, backgroundColor: colors.navy, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 16, alignItems: "center" },
  toastErr: { backgroundColor: colors.dangerFg },
  toastText: { color: "#fff", fontSize: 15, fontWeight: "600", textAlign: "center" },
});
