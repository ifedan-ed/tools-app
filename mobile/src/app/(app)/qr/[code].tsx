// pedai://qr/<code>: the link in the website's sign-in QR, opened by the
// phone's camera. The approval screen with that code read at once; approving
// still waits for the person's tap (components/ApproveSignIn.tsx). Signed out, the app
// shows its sign-in first, as for any link.
import { useLocalSearchParams } from "expo-router";

import { ApproveSignIn } from "@/components/ApproveSignIn";

export default function ApproveFromLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  return <ApproveSignIn linked={typeof code === "string" ? code : ""} />;
}
