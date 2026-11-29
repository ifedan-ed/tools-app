// pedai://auth: the old browser-sheet sign-in's return address. Nothing
// signs in through it any more (the sign-in screen is native: app/signin.tsx);
// a link to it that still arrives (an old page, the server's "update the app"
// answer to a stale start) steps straight back instead of an "Unmatched
// Route" page.
import { useEffect } from "react";
import { router } from "expo-router";

export default function AuthReturn() {
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, []);
  return null;
}
