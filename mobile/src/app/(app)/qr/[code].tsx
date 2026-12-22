// pedai://qr/<code>: the link in the website's sign-in QR, opened by the
// phone's camera. The approval screen with that code read at once; approving
// still waits for the person's tap (components/ApproveSignIn.tsx). Signed out, the app
// shows its sign-in first and comes back here after it
// (lib/linkAfterSignIn.ts). A second code opened over the first starts afresh.
import { useLocalSearchParams } from "expo-router";

import { ApproveSignIn } from "@/components/ApproveSignIn";

export default function ApproveFromLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  return <ApproveSignIn key={code} linked={typeof code === "string" ? code : ""} />;
}
