// Signing in, natively, with Tools' own sign-in on the PedsHub account
// (lib/signin.ts; the server's docs/authentication.md): the website's steps,
// by the same API. The email; then the password, with "Email me a code
// instead" under it; a second step only when the person has one (an
// authenticator app) or their PedsHub organisation requires it; setting an
// authenticator app up there and then when one is required and missing.
// "Forgot password?" emails a link that opens the website; "Create an
// account" opens the website's sign-up (as the administrator allows). The
// answer is this phone's session token, kept in the Keychain/Keystore as
// before (lib/session). Passkeys need the store build (react-native-passkey
// and the associated domain): until then the website's are used there.
import { useEffect, useState, type ComponentProps } from "react";
import { Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as WebBrowser from "expo-web-browser";
import { SafeAreaView } from "react-native-safe-area-context";

import { KeyboardRoom } from "@/components/KeyboardRoom";
import { Button, useToast } from "@/components/ui";
import { useSession } from "@/lib/session";
import { load as loadKept, save as saveKept } from "@/lib/storage";
import { deviceLabel, groupedKey, post, SignInOptions, screenFor, signInConfig, SignInError, type Answer, type CardStore, type Config } from "@/lib/signin";
import { colors, gutter } from "@/lib/theme";
import { screenDrawn } from "@/lib/firstScreen";

type Step = "email" | "password" | "code" | "second" | "setup" | "forgot" | "forgotSent";

const SECOND: Record<string, string> = { totp: "Authenticator app", email_code: "Emailed code", recovery_code: "Recovery code" };

// Where the phone keeps the server's known-device token (lib/signin.ts
// post): the same secure store as the session token.
const cards: CardStore = { load: loadKept, save: saveKept };
// The kept sign-in options (site settings, nothing personal): AsyncStorage.
const phoneStore = { get: (k: string) => AsyncStorage.getItem(k), set: (k: string, v: string) => AsyncStorage.setItem(k, v), remove: (k: string) => AsyncStorage.removeItem(k) };

export default function SignIn() {
  // The address is built into the app (lib/session's DEFAULT_SERVER): there
  // is no field to type another one.
  const { server: srv, setSignedIn } = useSession();
  const toast = useToast();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [flow, setFlow] = useState("");
  const [methods, setMethods] = useState<string[]>([]);
  const [method, setMethod] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [setup, setSetup] = useState<{ uri: string; secret: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ reason: string; message: string } | null>(null);
  const [notice, setNotice] = useState("");
  // The email field shows at once ("ready"), with the options kept from the
  // last time (lib/signin, KEPT_OPTIONS_KEY) until the server's answer
  // replaces them. Until 2026-11-29 the screen said only "One moment…" until
  // the server answered, many seconds on a slow network.
  const [mode, setMode] = useState<"loading" | "ready" | "off" | "unreachable">("ready");
  const [why, setWhy] = useState("");
  const [config, setConfig] = useState<Config | null>(null);
  const [options] = useState(() => new SignInOptions(phoneStore, signInConfig, (c, m, w) => { setConfig(c); setMode(m); setWhy(w); }));
  const on = (m: string) => !!config?.methods.includes(m);
  const ask = () => { setMode("loading"); options.ask(srv); };
  useEffect(() => { options.ask(srv); }, [options, srv]);

  const go = (s: Step) => { setError(null); setNotice(""); setCode(""); setStep(s); };

  const onAnswer = async (a: Answer) => {
    if (a.flow) setFlow(a.flow);
    const next = screenFor(a);
    if (next.name === "done") { await setSignedIn(srv, next.token); return; }
    if (next.name === "second") { setMethods(next.methods); setMethod(next.methods[0]); setCodeSent(false); go("second"); return; }
    if (next.name === "setup") {
      go("setup");
      setSetup(await post<{ uri: string; secret: string }>(srv, "totp/setup", { flow: a.flow || flow }, cards));
      return;
    }
    if (next.name === "code") go("code");
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null); setNotice("");
    try {
      await fn();
    } catch (e: any) {
      const r = e instanceof SignInError ? { reason: e.reason, message: e.message } : { reason: "", message: e?.message || "Sign-in failed" };
      if (r.reason === "flow_expired") setStep("email");
      setError(r);
    }
    setBusy(false);
  };

  const start = () => run(async () => {
    // Nothing kept and the server not answered yet: which way in comes
    // first is its to say, so wait for it here (the email is sent anyway).
    if (!options.current) await options.settled;
    const a = await post<Answer>(srv, "start", { email, device: deviceLabel(Platform.OS) }, cards);
    setFlow(a.flow || "");
    setPassword("");
    // The first way in offered: a password, else a code.
    if (options.current?.methods.includes("password")) { go("password"); return; }
    await onAnswer(await post<Answer>(srv, "code/send", { flow: a.flow }, cards));
    setNotice(`We've sent a code to ${email}.`);
  });
  const withPassword = () => run(async () => onAnswer(await post<Answer>(srv, "password", { flow, password }, cards)));
  const sendCode = () => run(async () => {
    const a = await post<Answer>(srv, "code/send", { flow }, cards);
    if (step === "second") { setCodeSent(true); setNotice(`We've emailed a code to ${email}.`); return; }
    await onAnswer(a);
    setNotice(`We've sent a code to ${email}.`);
  });
  const checkCode = () => run(async () => onAnswer(await post<Answer>(srv, "code/check", { flow, code: code.trim() }, cards)));
  const second = () => run(async () => {
    const path = method === "totp" ? "totp" : method === "recovery_code" ? "recovery" : "code/check";
    await onAnswer(await post<Answer>(srv, path, { flow, code: code.trim() }, cards));
  });
  const confirmSetup = () => run(async () => onAnswer(await post<Answer>(srv, "totp", { flow, code: code.trim() }, cards)));
  const forgot = () => run(async () => {
    await post(srv, "reset/send", { email }, cards);
    go("forgotSent");
  });
  const website = (path: string) => WebBrowser.openBrowserAsync(`${srv}${path}`).catch(() => {});

  const field = (props: ComponentProps<typeof TextInput>) => (
    <TextInput placeholderTextColor={colors.subtle} autoCorrect={false} {...props} style={[st.input, props.style]} />
  );

  return (
    // Laid out: the sign-in screen is up, and the splash may go (lib/firstScreen).
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.card }} onLayout={screenDrawn}>
      <KeyboardRoom style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled">
          <Image source={require("../../assets/splash-icon.png")} style={st.icon} />
          <Text style={st.h1}>PedsHub</Text>
          <Text style={st.h2}>Clinical Tools</Text>

          {mode === "loading" && <Text style={st.lead}>One moment…</Text>}
          {mode === "unreachable" && (
            <>
              <Text style={st.error} accessibilityRole="alert">{why || `${srv.replace(/^https?:\/\//, "")} could not be reached. Check your connection.`}</Text>
              <Button kind="primary" label="Try again" onPress={() => ask()} style={st.full} />
            </>
          )}
          {mode === "off" && <Text style={st.error} accessibilityRole="alert">Sign-in is not set up on this server yet.</Text>}
          {mode === "ready" && <View style={st.panel}>
            {error ? <Text style={st.error} accessibilityRole="alert" testID="signin-error">{error.message}</Text> : null}
            {error?.reason === "locked" ? <LinkText label="Choose a new password" onPress={() => go("forgot")} /> : null}
            {error?.reason === "no_account" && config?.join === "open" ? <LinkText label="Create an account" onPress={() => website("/")} /> : null}
            {notice ? <Text style={st.notice}>{notice}</Text> : null}

            {step === "email" && (
              <>
                <Text style={st.label}>Email</Text>
                {field({ value: email, onChangeText: setEmail, keyboardType: "email-address", autoCapitalize: "none",
                  autoComplete: "email", textContentType: "username", onSubmitEditing: start, returnKeyType: "next",
                  testID: "signin-email", accessibilityLabel: "Email" })}
                <Button kind="primary" label="Continue" busy={busy} disabled={!email.trim()} onPress={start} style={st.full} />
                {config?.join === "open" ? <LinkText label="New to PedsHub? Create an account" onPress={() => website("/")} /> : null}
              </>
            )}

            {step === "password" && (
              <>
                <Who email={email} onChange={() => go("email")} />
                <Text style={st.label}>Password</Text>
                {field({ value: password, onChangeText: setPassword, secureTextEntry: true, autoCapitalize: "none",
                  autoComplete: "password", textContentType: "password", onSubmitEditing: withPassword, returnKeyType: "go",
                  autoFocus: true, testID: "signin-password", accessibilityLabel: "Password" })}
                <Button kind="primary" label="Sign in" icon="key" busy={busy} disabled={!password} onPress={withPassword} style={st.full} />
                {on("email_code") ? <LinkText label="Email me a code instead" onPress={sendCode} disabled={busy} /> : null}
                <LinkText label="Forgot password?" onPress={() => go("forgot")} disabled={busy} />
              </>
            )}

            {step === "code" && (
              <>
                <Who email={email} onChange={() => go("email")} />
                <Text style={st.label}>Code from the email</Text>
                {field({ value: code, onChangeText: setCode, keyboardType: "number-pad", textContentType: "oneTimeCode",
                  autoComplete: "one-time-code", maxLength: 12, autoFocus: true, onSubmitEditing: checkCode,
                  style: st.code, testID: "signin-code", accessibilityLabel: "Code from the email" })}
                <Button kind="primary" label="Sign in" busy={busy} disabled={!code.trim()} onPress={checkCode} style={st.full} />
                <LinkText label="Send a new code" onPress={sendCode} disabled={busy} />
                {on("password") ? <LinkText label="Use your password instead" onPress={() => go("password")} disabled={busy} /> : null}
              </>
            )}

            {step === "second" && (
              <>
                <Text style={st.lead}>{"One more step: confirm it's you."}</Text>
                {methods.length > 1 && (
                  <View style={st.choices}>
                    {methods.map((m) => (
                      <Pressable key={m} onPress={() => { setMethod(m); setCode(""); setError(null); setNotice(""); }}
                        style={[st.choice, m === method && st.choiceOn]} accessibilityRole="tab" accessibilityState={{ selected: m === method }}>
                        <Text style={[st.choiceText, m === method && { color: colors.primary }]}>{SECOND[m]}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                {method === "email_code" && !codeSent ? (
                  <Button kind="primary" label="Email me a code" busy={busy} onPress={sendCode} style={st.full} />
                ) : (
                  <>
                    <Text style={st.label}>{method === "totp" ? "Code from your authenticator app" : method === "recovery_code" ? "One of your recovery codes" : "Code from the email"}</Text>
                    {field({ value: code, onChangeText: setCode, keyboardType: method === "recovery_code" ? "default" : "number-pad",
                      autoCapitalize: "none", textContentType: "oneTimeCode", maxLength: 20, autoFocus: true, onSubmitEditing: second,
                      style: st.code, testID: "signin-second", accessibilityLabel: "Second step code" })}
                    <Button kind="primary" label="Confirm" busy={busy} disabled={!code.trim()} onPress={second} style={st.full} />
                  </>
                )}
              </>
            )}

            {step === "setup" && (
              <>
                <Text style={st.lead}>Your PedsHub account needs two-step verification. Add it to an authenticator app on this phone, then type the code it shows.</Text>
                {setup ? (
                  <>
                    <Button label="Add to an authenticator app" icon="external" style={st.full}
                      onPress={() => Linking.openURL(setup.uri).catch(() => toast("No authenticator app opened it: type the key instead", { error: true }))} />
                    <Text style={[st.label, { marginTop: 14 }]}>Or type this key into the app</Text>
                    <Text selectable style={st.key} testID="totp-key">{groupedKey(setup.secret)}</Text>
                    <Text style={st.label}>The 6-digit code the app shows</Text>
                    {field({ value: code, onChangeText: setCode, keyboardType: "number-pad", maxLength: 8, onSubmitEditing: confirmSetup,
                      style: st.code, testID: "totp-code", accessibilityLabel: "Authenticator code" })}
                    <Button kind="primary" label="Confirm" busy={busy} disabled={code.trim().length < 6} onPress={confirmSetup} style={st.full} />
                  </>
                ) : <Text style={st.lead}>One moment…</Text>}
              </>
            )}

            {step === "forgot" && (
              <>
                <Text style={st.lead}>{"We'll email you a link to choose a new password for your PedsHub account. It opens the website; then sign in here with the new password."}</Text>
                <Text style={st.label}>Email</Text>
                {field({ value: email, onChangeText: setEmail, keyboardType: "email-address", autoCapitalize: "none", accessibilityLabel: "Email" })}
                <Button kind="primary" label="Email me a link" busy={busy} disabled={!email.trim()} onPress={forgot} style={st.full} />
                <LinkText label="Back to sign in" onPress={() => go("email")} />
              </>
            )}
            {step === "forgotSent" && (
              <>
                <Text style={st.lead}>{`We've sent a link to ${email}. Open it, choose a new password, then sign in here with it.`}</Text>
                <Button kind="primary" label="Back to sign in" onPress={() => go("email")} style={st.full} />
              </>
            )}
          </View>}

        </ScrollView>
      </KeyboardRoom>
    </SafeAreaView>
  );
}

function Who({ email, onChange }: { email: string; onChange: () => void }) {
  return (
    <View style={st.who}>
      <Text style={st.whoText} numberOfLines={1}>{email}</Text>
      <Pressable onPress={onChange} accessibilityRole="button" hitSlop={8}><Text style={st.link}>Not you?</Text></Pressable>
    </View>
  );
}

function LinkText({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={{ alignSelf: "center", paddingVertical: 10 }}>
      <Text style={[st.link, disabled && { opacity: 0.5 }]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  wrap: { flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: gutter + 8, paddingVertical: 30 },
  icon: { width: 104, height: 104, marginBottom: 16 },
  h1: { color: colors.navy, fontSize: 34, fontWeight: "800", letterSpacing: -0.5 },
  h2: { color: colors.primary, fontSize: 19, fontWeight: "700", marginTop: 2 },
  panel: { alignSelf: "stretch", marginTop: 24 },
  label: { color: colors.text, fontWeight: "700", marginBottom: 6, marginTop: 4 },
  input: { height: 50, borderRadius: 12, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, color: colors.text, paddingHorizontal: 14, fontSize: 16, marginBottom: 12 },
  code: { letterSpacing: 4, textAlign: "center", fontSize: 18 },
  full: { alignSelf: "stretch", marginTop: 2 },
  link: { color: colors.primary, fontSize: 15, fontWeight: "600" },
  lead: { color: colors.muted, fontSize: 15, lineHeight: 21, marginBottom: 12, marginTop: 8, textAlign: "center" },
  error: { color: colors.dangerFg, backgroundColor: colors.dangerSoft, borderColor: colors.dangerBd, borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 12, marginTop: 12, fontSize: 14.5, alignSelf: "stretch" },
  notice: { color: colors.okFg, backgroundColor: colors.okSoft, borderColor: "#a7f3d0", borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 12, fontSize: 14.5 },
  who: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, padding: 10, borderRadius: 10, backgroundColor: colors.bg, marginBottom: 12 },
  whoText: { flex: 1, color: colors.text, fontSize: 15 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "center", marginBottom: 12 },
  choice: { paddingHorizontal: 12, height: 36, borderRadius: 999, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  choiceOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceText: { color: colors.muted, fontWeight: "600", fontSize: 14 },
  key: { fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }), fontSize: 17, color: colors.text, textAlign: "center", padding: 10, backgroundColor: colors.bg, borderRadius: 10, marginBottom: 12, letterSpacing: 1 },
});
