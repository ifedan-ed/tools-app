// Where a Scribe note's own page is: /scribe/<draft id>, inside the Scribe
// tab's stack, so the tab bar stays and the page is as it was left when the
// person comes back to the tab.
import type { RecorderSnapshot } from "../recorder";
import { getRecording, recordingsLoaded } from "../recordings";
import { isTypeId } from "../noteTypes";
import { draftsLoaded, getDraft, getDrafts, newDraft } from "./drafts";
import { adoptRecording, type ScribeItem } from "./store";

export const notePage = (draftId: string) => `/scribe/${draftId}`;

export function itemHref(item: ScribeItem): string {
  return notePage(item.id);
}

/** Whether the screen showing is this note's own page (where the bar stays out of the way). */
export function isItemPage(item: ScribeItem, pathname: string, _recParam?: string): boolean {
  return pathname === notePage(item.id);
}

/** Where /record takes the person: the page of the recording asked for (?rec=<id>, still on the phone or
 * already handed to its note), else of the recording running, else Scribe. Never starts anything. */
export async function recordingPage(rec: string | undefined, snap: Pick<RecorderSnapshot, "phase" | "draftId">): Promise<string> {
  await Promise.all([recordingsLoaded(), draftsLoaded()]);
  if (rec) {
    const r = getRecording(rec);
    if (r) return notePage(adoptRecording(r));
    const owner = getDrafts().find((d) => d.delivered.includes(rec) || d.recorded.some((x) => x.id === rec));
    if (owner) return notePage(owner.id);
  }
  if (snap.phase !== "idle" && snap.draftId && getDraft(snap.draftId)) return notePage(snap.draftId);
  return "/scribe";
}

// The note forms' old addresses (app/(app)/clinical/*), each now a new note of its type.
export const CLINICAL: Record<string, string> = {
  "sick-visit": "sickvisit", "well-visit": "wellvisit", "ed-visit": "ed", "hospital-course": "hospital", "chart-review": "chart",
};

/** /clinical/<form>: a new note of that type, on its page. */
export function clinicalPage(form: string): string {
  const type = CLINICAL[form];
  return isTypeId(type) ? notePage(newDraft(type).id) : "/scribe";
}

/** /encounter/<id>: the saved encounter's note page (the page fetches it if it isn't on the phone yet). */
export const encounterPage = (id: string | number) => (/^\d+$/.test(String(id)) ? notePage(`enc-${id}`) : "/scribe");
