// "Approve a sign-in": signing a computer's browser in to Tools from
// this phone (lib/approveSignin.ts; tools-go docs/signin.md, "Signing in
// with the phone"). The website's QR (pedai://qr/<code>) is scanned here
// (QrScanner.tsx), or the code under it is typed, or it arrives in that link,
// opened by the phone's own camera app (the app/(app)/qr/[code] route). The
// screen, its words and its look are the PedsHub app's. The app reads what is asking (the browser and system,
// its address, whether it is this phone's network) and the two words the
// website shows, and the person taps Approve or Deny. Approved, that browser
// is signed in to this account; this phone stays as it is.
//
// The words are the check against a page showing somebody else's code: if
// they are not the words on the screen in front of you, deny. A code from a
// link or the camera is read at once but never approved without the tap.
//
// Builds before 1.0.6 have no camera module (lib/qrCamera.ts): there this
// screen has the typed code only.
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { KeyboardRoom } from "@/components/KeyboardRoom";
import { QrScanner } from "@/components/QrScanner";
import { Button, Card, haptic } from "@/components/ui";
import { answerRequest, codeFrom, readRequest, shown, type SignInRequest } from "@/lib/approveSignin";
import { qrCamera } from "@/lib/qrCamera";
import { colors, gutter } from "@/lib/theme";

export function ApproveSignIn({ linked }: { linked?: string }) {
  // A code from the QR's link is read as soon as the screen opens.
  const linkedCode = linked ? codeFrom(linked) : null;
  const [typed, setTyped] = useState(linked || "");
  const [camera] = useState(qrCamera);
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [req, setReq] = useState<SignInRequest | null>(null);
  const [done, setDone] = useState<"approved" | "denied" | null>(null);
  const [busy, setBusy] = useState(!!linkedCode);
  const [error, setError] = useState(linked && !linkedCode ? NOT_A_CODE : "");

  // What asked, for a code: shown with the words, or the server's refusal.
  // Answers for a screen already left are dropped (live).
  const read = (c: string, live: () => boolean) => readRequest(c).then(
    (r) => { if (live()) { setReq(r); setCode(c); setError(""); setBusy(false); } },
    (e: any) => { if (live()) { setError(e?.message || "That sign-in request could not be read."); setBusy(false); } },
  );

  const look = (raw: string) => {
    const c = codeFrom(raw);
    if (!c) { setError(NOT_A_CODE); return; }
    setBusy(true); setError("");
    read(c, () => true);
  };

  // Opened from the QR's link: read it at once (approving still waits for the tap).
  useEffect(() => {
    if (!linkedCode) return undefined;
    let live = true;
    read(linkedCode, () => live);
    return () => { live = false; };
  }, [linkedCode]);

  const answer = async (approve: boolean) => {
    if (!code) return;
    setBusy(true); setError("");
    try {
      await answerRequest(code, approve);
      haptic(approve ? "success" : "warning");
      setDone(approve ? "approved" : "denied");
    } catch (e: any) {
      setError(e?.message || "That didn't go through.");
    }
    setBusy(false);
  };

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Approve a sign-in" onBack={() => (router.canGoBack() ? router.back() : router.replace("/more"))} />
      <KeyboardRoom>
        <ScrollView contentContainerStyle={{ padding: gutter, gap: 14 }} keyboardShouldPersistTaps="handled">
          {error ? <Text style={st.error} accessibilityRole="alert" testID="approve-error">{error}</Text> : null}

          {!req && !done && scanning && camera && (
            <QrScanner camera={camera} onCode={(c) => { setScanning(false); look(c); }} onCancel={() => setScanning(false)} />
          )}

          {!req && !done && !scanning && (
            <Card style={{ gap: 12 }}>
              {camera ? (
                <>
                  <Button kind="primary" icon="eye" label="Scan the QR code" lines={2} disabled={busy} onPress={() => { setError(""); setScanning(true); }} />
                  <Text style={st.lead}>On the computer, choose “Sign in with your phone”. Scan its QR code, or type the code shown under it.</Text>
                </>
              ) : (
                <Text style={st.label}>Code from the computer</Text>
              )}
              <TextInput value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} autoComplete="off"
                maxLength={12} placeholder="ABCD-2345" placeholderTextColor={colors.subtle} style={st.input} maxFontSizeMultiplier={1.6}
                accessibilityLabel="Code from the computer" testID="approve-code" returnKeyType="go" onSubmitEditing={() => look(typed)} />
              <Button kind="primary" label="Continue" busy={busy} disabled={!typed.trim()} onPress={() => look(typed)} />
            </Card>
          )}

          {req && code && !done && (
            <Card style={{ gap: 12 }}>
              <Text style={st.lead}>Does the computer show these words?</Text>
              <Text style={st.words} testID="approve-words">{req.words}</Text>
              <Row label="Code" value={shown(code)} />
              <Row label="Browser" value={req.browser} />
              <Row label="Address" value={req.ip} />
              {req.same_network ? (
                <Text style={st.ok}>Same network as this phone.</Text>
              ) : (
                <Text style={st.warn} testID="approve-other-network">{"Not this phone's network. Approve only if you are at that computer."}</Text>
              )}
              <Button kind="primary" icon="check" label="Approve" busy={busy} onPress={() => answer(true)} />
              <Button kind="danger" icon="x" label="Deny" disabled={busy} onPress={() => answer(false)} />
            </Card>
          )}

          {done && (
            <Card style={{ gap: 12, alignItems: "center" }}>
              <Icon name={done === "approved" ? "check" : "x"} size={36} color={done === "approved" ? colors.ok : colors.danger} />
              <Text style={st.lead} testID="approve-done">{done === "approved" ? "Approved. The computer is signing in." : "Denied. Nothing was signed in."}</Text>
              <Button label="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace("/more"))} style={{ alignSelf: "stretch" }} />
            </Card>
          )}
        </ScrollView>
      </KeyboardRoom>
    </SafeAreaView>
  );
}

const NOT_A_CODE = "That isn't a sign-in code.";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={st.row}>
      <Text style={st.sub}>{label}</Text>
      <Text style={st.value} selectable>{value}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  label: { color: colors.text, fontSize: 15, fontWeight: "700" },
  lead: { color: colors.text, fontSize: 15.5, lineHeight: 22, textAlign: "center" },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, minHeight: 52, fontSize: 20, letterSpacing: 3, textAlign: "center", color: colors.text, backgroundColor: colors.card },
  words: { color: colors.primary, fontSize: 24, fontWeight: "800", textAlign: "center", paddingVertical: 8, backgroundColor: colors.primarySoft, borderRadius: 10 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  sub: { color: colors.muted, fontSize: 14 },
  value: { color: colors.text, fontSize: 14, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  ok: { color: colors.okFg, fontSize: 14 },
  warn: { color: colors.warnFg, backgroundColor: colors.warnBg, padding: 10, borderRadius: 10, fontSize: 14, lineHeight: 20 },
  error: { color: colors.dangerFg, backgroundColor: colors.dangerSoft, borderColor: colors.dangerBd, borderWidth: 1, borderRadius: 10, padding: 10, fontSize: 14.5 },
});
