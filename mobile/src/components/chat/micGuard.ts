// The chat's microphones (the box's mic and Voice conversation) while a
// Scribe recording is on: lib/mic.ts's rule, unchanged — a spoken question
// never cuts a recording that is going, and may go while it is paused. So
// they are greyed (with a small red dot) only while it is live, and a tap
// says why, in mic.ts's own words.
import { RECORDING_GOING } from "@/lib/mic";
import type { RecorderPhase } from "@/lib/recorder";

export function micGuard(phase: RecorderPhase): { greyed: boolean; refusal: string | null } {
  const live = phase === "recording";
  return { greyed: live, refusal: live ? RECORDING_GOING : null };
}

/** A tap on the mic or Voice conversation: refused (the reason is returned,
 * for a toast) before anything starts — while a recording is live, or while
 * the screen gives a reason nothing can be asked yet (`wait`: the saved chat
 * is still opening); otherwise `start` runs and null comes back. */
export function pressMic(phase: RecorderPhase, start: () => void, wait?: string | null): string | null {
  const { refusal } = micGuard(phase);
  if (refusal) return refusal;
  if (wait) return wait;
  start();
  return null;
}
