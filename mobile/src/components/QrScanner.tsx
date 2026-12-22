// The camera, reading the QR code on a computer that is signing in: for
// "Approve a sign-in". The same scanner as the PedsHub app's, and with it:
// a code that is not a PedsHub Tools sign-in is said and the camera carries
// on (what it holds is never opened), a refused camera offers Settings, and
// there is a light for a dark room. The camera is asked for when this opens,
// which is when the person pressed Scan. Shown only where lib/qrCamera has a
// camera; the permission sentence is app.json's.
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, Linking, StyleSheet, Text, View } from "react-native";

import { Button, haptic } from "@/components/ui";
import { codeFromScan } from "@/lib/approveSignin";
import type { QrCamera } from "@/lib/qrCamera";
import { colors } from "@/lib/theme";

const NOT_OURS = "That is not a PedsHub Tools sign-in code. Point the camera at the code on the computer.";

export function QrScanner({ camera, onCode, onCancel }: { camera: QrCamera; onCode: (code: string) => void; onCancel: () => void }) {
  const { CameraView, useCameraPermissions } = camera;
  const [permission, ask, check] = useCameraPermissions();
  const asked = useRef(false);
  const done = useRef(false);
  const refused = useRef("");
  const [wrong, setWrong] = useState(false);
  const [failed, setFailed] = useState(false);
  const [torch, setTorch] = useState(false);

  // Once: Android lets an app ask again straight after a refusal, and
  // asking again then would only put the same question up twice.
  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
    asked.current = true;
    ask().catch(() => {});
  }, [permission, ask]);

  // Back from Settings, where the camera may have been turned on.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") check().catch(() => {}); });
    return () => sub.remove();
  }, [check]);

  const read = (data: string) => {
    // One read is enough; the camera keeps reporting the same code.
    if (done.current) return;
    const code = codeFromScan(data);
    if (code) { done.current = true; haptic("success"); onCode(code); return; }
    if (refused.current === data) return;
    refused.current = data;
    setWrong(true);
    AccessibilityInfo.announceForAccessibility(NOT_OURS);
  };

  if (!permission) return null;
  const type = <Button label="Type the code instead" lines={2} onPress={onCancel} />;
  if (!permission.granted) {
    return (
      <View style={st.box} testID="scan-no-camera">
        <Text style={st.text}>{"PedsHub Tools needs the camera to read the code on the computer's screen. You can type the code instead."}</Text>
        {permission.canAskAgain ? (
          <Button kind="primary" icon="camera" label="Allow the camera" lines={2} onPress={() => { ask().catch(() => {}); }} />
        ) : (
          <>
            <Text style={st.text}>{"The camera is turned off for PedsHub Tools in this phone's Settings."}</Text>
            <Button kind="primary" icon="gear" label="Open Settings" lines={2} onPress={() => { Linking.openSettings().catch(() => {}); }} />
          </>
        )}
        {type}
      </View>
    );
  }
  if (failed) {
    return (
      <View style={st.box}>
        <Text style={st.text} accessibilityRole="alert">{"The camera didn't start. Another app may be using it."}</Text>
        {type}
      </View>
    );
  }
  return (
    <View style={st.box}>
      <Text style={st.text}>{"Point the camera at the QR code on the computer's screen."}</Text>
      <View style={st.camera}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => read(data)}
          onMountError={() => setFailed(true)}
        />
        <View style={st.frame} pointerEvents="none" />
      </View>
      {wrong ? <Text style={st.wrong} testID="scan-wrong">{NOT_OURS}</Text> : null}
      <Button icon="bulb" label={torch ? "Turn the light off" : "Turn the light on"} lines={2} onPress={() => setTorch(!torch)} />
      {type}
    </View>
  );
}

const st = StyleSheet.create({
  box: { gap: 12 },
  // Dark before the camera's picture arrives. No wider than a phone, so on
  // an iPad the buttons under it stay on the screen.
  camera: { width: "100%", maxWidth: 420, alignSelf: "center", aspectRatio: 1, borderRadius: 16, overflow: "hidden", backgroundColor: colors.navy },
  frame: { position: "absolute", top: "16%", left: "16%", right: "16%", bottom: "16%", borderWidth: 3, borderColor: "#ffffff", borderRadius: 18 },
  text: { color: colors.text, fontSize: 15, lineHeight: 21, textAlign: "center" },
  wrong: { color: colors.warnFg, backgroundColor: colors.warnBg, padding: 10, borderRadius: 10, fontSize: 14, lineHeight: 20 },
});
