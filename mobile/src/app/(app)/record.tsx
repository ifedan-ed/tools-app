// /record, kept as an address: the recording pill, older links and the
// transcript notifications of newer builds (/record?rec=<id>) open the page of
// the note the recording belongs to — the one running, or the one asked for —
// and anything else opens Scribe. It never turns the microphone on, whatever
// the link says (pedai://record?…&start=1 included): only a tap on a capture
// button in the app records.
import { useEffect, useState } from "react";
import { Redirect, useLocalSearchParams } from "expo-router";

import { Loading } from "@/components/ui";
import { getRecorderSnapshot } from "@/lib/recorder";
import { recordingPage } from "@/lib/scribe/routes";

export default function RecordRedirect() {
  const { rec } = useLocalSearchParams<{ rec?: string }>();
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    recordingPage(rec, getRecorderSnapshot()).then((h) => { if (live) setHref(h); });
    return () => { live = false; };
  }, [rec]);
  if (!href) return <Loading />;
  return <Redirect href={href as any} />;
}
