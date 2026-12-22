// A microphone for one place in a note — a Hospital Course document's
// Dictate, SSHADESS's Listen In — through the app-wide recorder, so the
// recording shows on the bar, carries on in the background and its words
// land there even with the page closed (lib/scribe/store.ts). While it
// records it is Stop; after, Transcribing… until the words are in. As every
// start, it saves a recording running elsewhere first (lib/mic.ts).
import { useRecorderSnapshot, stopRecording } from "@/lib/recorder";
import type { Target } from "@/lib/recordings";
import { recordFor } from "@/lib/scribe/capture";
import { useScribeItem } from "@/lib/scribe/store";
import { Button, haptic } from "../ui";

export function TargetMic({ draftId, target, label }: { draftId: string; target: Target; label: string }) {
  const snap = useRecorderSnapshot();
  const item = useScribeItem(draftId);
  const live = snap.draftId === draftId && snap.target === target && (snap.phase === "recording" || snap.phase === "paused");
  const pending = item?.recordings.some((r) => (r.target || "transcript") === target && r.status !== "ready") || (snap.draftId === draftId && snap.target === target && snap.phase === "finishing");
  if (snap.draftId === draftId && snap.target === target && snap.phase === "unsaved") {
    return <Button small icon="refresh" label="Retry save" onPress={async () => { if (await stopRecording()) haptic("success"); }} />;
  }
  if (live) return <Button small kind="danger" icon="stop" label="Stop" onPress={async () => { if (await stopRecording()) haptic("success"); }} />;
  if (pending) return <Button small icon="mic" label="Transcribing…" busy />;
  return <Button small icon="mic" label={label} onPress={async () => { if (await recordFor(draftId, target)) haptic("start"); }} />;
}
