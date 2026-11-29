// Voice conversation's words and what it reads aloud. A turn: tap, speak,
// tap — the speech goes to /transcribe (a quick mic through lib/mic.ts, so
// it never cuts a Scribe recording) — the question is asked in the open chat
// like any other (each turn is saved there), and the answer is read aloud
// with lib/notekit/speech.ts's readAloud (/text-to-speech).
//
// What is read is the website's own speakableText
// (public/js/assistant/speakable.js, synced into src/shared): no markdown,
// tables, code or citation markers read out. It removes "[1]" but leaves a
// cluster such as "[2, 3]", so the clusters go first here.

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Shared = require("../shared/speakable.js") as { speakableText(markdown: string): string };

/** The answer as a voice should read it. */
export function spokenAnswer(markdown: string): string {
  return Shared.speakableText(String(markdown || "").replace(/\[(?:\d+\s*,\s*)+\d+\]/g, " "));
}

export type VoiceState = "idle" | "listening" | "transcribing" | "asking" | "speaking" | "failed" | "unavailable" | "noVoice";

/** The state line, in the website's words. */
export const VOICE_WORDS: Record<VoiceState, string> = {
  idle: "Tap to speak",
  listening: "Listening…",
  transcribing: "Transcribing…",
  asking: "Asking…",
  speaking: "Speaking…",
  failed: "Answer failed — tap to speak",
  unavailable: "Microphone unavailable",
  noVoice: "Voice reply unavailable — tap to speak",
};

/** The line under it. */
export const VOICE_SUB: Partial<Record<VoiceState, string>> = {
  listening: "Tap the circle when you're done",
  speaking: "Tap to interrupt",
};

/** When read aloud is off for the account (the server's 403). */
export const SPOKEN_OFF = "Spoken answers are off for this account — answers appear in the chat.";

/** Whether readAloud failed because read aloud is off for this account
 * (speech.ts says so for a 403). */
export function readAloudOff(message: string | undefined | null): boolean {
  return /isn't on for this account|\(403\)/.test(String(message || ""));
}

/** What a tap on the circle does in each state. */
export function circleTap(state: VoiceState): "start" | "finish" | "interrupt" | "none" {
  if (state === "idle" || state === "failed" || state === "noVoice" || state === "unavailable") return "start";
  if (state === "listening") return "finish";
  if (state === "speaking") return "interrupt";
  return "none";
}
