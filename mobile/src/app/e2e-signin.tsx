// The integrated tests' way in, in builds with the "e2e" profile only: the
// test account's session (scripts/test-session.sh) arrives in a link and is
// kept as a sign-in would keep it. Any other build sends the link to the start.
import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";

import { useSession } from "@/lib/session";

const E2E = process.env.EXPO_PUBLIC_E2E === "1";

export default function E2ESignIn() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { server, setSignedIn } = useSession();
  useEffect(() => {
    if (E2E && token) setSignedIn(server, token).then(() => router.replace("/"));
    else router.replace("/");
  }, [token, server, setSignedIn]);
  return null;
}
