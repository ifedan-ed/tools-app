// Scribe's one list: what is in progress, then the saved encounters by day.
//
// IN PROGRESS comes first, in the order the person needs it: the recording
// going, a transcription that failed (or a note changed elsewhere), a note
// that needs a field (the chief complaint, the age), a transcript ready to
// review, what is being sent or transcribed, what waits for signal, and what
// waits to be saved. Then TODAY, YESTERDAY, THIS WEEK and EARLIER: every
// encounter saved on the server (GET /encounters/saved, all eight types,
// made here or on the website), each listed once — by its encounter id — and
// the phone's draft of it wins over the server's row (it may have edits the
// server doesn't have yet). The first 30 rows show, then "Show all".
// Search matches the label, the note's first lines and the type's name; the
// type chips narrow it to one type.
import { noteType, type TypeId } from "../noteTypes";
import type { SavedEncounter } from "../notekit/requests";
import { chipFor, progressRank, type ScribeItem, type Tone } from "./store";

// The list shows this many rows before "Show all (N)".
export const FIRST_ROWS = 30;

export type Row = {
  key: string;
  /** The phone's draft, when there is one; the page is /scribe/<draftId> or /scribe/enc-<encounterId>. */
  draftId?: string;
  encounterId?: number;
  type: TypeId;
  title: string;
  meta: string;
  preview: string;
  chip: { label: string; tone: Tone } | null;
  item?: ScribeItem;
  encounter?: SavedEncounter;
  at: number;
};

export type Group = { title: string; rows: Row[] };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hhmm = (at: number) => { const d = new Date(at); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const shortDay = (at: number) => { const d = new Date(at); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const startOfDay = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** Today, Yesterday, This week (the 7 days before), or Earlier. */
export function dayGroup(at: number, now = Date.now()): "Today" | "Yesterday" | "This week" | "Earlier" {
  const today = startOfDay(now);
  if (at >= today) return "Today";
  if (at >= today - 86_400_000) return "Yesterday";
  if (at >= today - 7 * 86_400_000) return "This week";
  return "Earlier";
}
export const DAY_GROUPS = ["Today", "Yesterday", "This week", "Earlier"] as const;

const isType = (t: string): t is TypeId => !!noteType(t) && noteType(t).id === t;
const firstLine = (text?: string) => (text || "").replace(/\s+/g, " ").trim();

function serverRow(e: SavedEncounter): Row {
  const type: TypeId = isType(e.enc_type) ? e.enc_type : "encounter";
  const at = Date.parse(e.updated_at) || 0;
  const until = e.expires_at ? ` · until ${shortDay(Date.parse(e.expires_at))}` : "";
  // ED's status on the server: Final once Save & Done, else a draft. The list (GET /encounters/saved)
  // doesn't say which stage, so a row not yet on the phone says "Draft"; once it is, "Stage N draft".
  const chip = type !== "ed" ? null
    : e.status === "final" ? { label: "Final", tone: "neutral" as const }
    : { label: "Draft", tone: "neutral" as const };
  return {
    key: `e${e.id}`, encounterId: e.id, type, title: e.label, meta: `${noteType(type).name} · ${hhmm(at)}${until}`,
    preview: firstLine(e.note_preview), chip, encounter: e, at,
  };
}

function draftRow(i: ScribeItem, server?: SavedEncounter): Row {
  const d = i.draft;
  const at = d.savedAt || d.updatedAt;
  const until = server?.expires_at ? ` · until ${shortDay(Date.parse(server.expires_at))}` : "";
  const inProgress = progressRank(i.state) != null;
  return {
    key: `d${d.id}`, draftId: d.id, encounterId: d.encounterId, type: d.type, title: i.title,
    meta: inProgress ? i.meta : `${noteType(d.type).name} · ${hhmm(at)}${until}`,
    preview: firstLine(d.note || server?.note_preview), chip: chipFor(i.state), item: i, encounter: server, at,
  };
}

export function matches(row: Row, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return row.title.toLowerCase().includes(q) || row.preview.toLowerCase().includes(q) || noteType(row.type).name.toLowerCase().includes(q);
}

/** The list: In progress, then the date groups, with search, the type filter and the first-30 limit applied. */
export function buildList({ items, encounters, query = "", type = null, now = Date.now(), all = false }: {
  items: ScribeItem[]; encounters: SavedEncounter[]; query?: string; type?: TypeId | null; now?: number; all?: boolean;
}): { inProgress: Row[]; groups: Group[]; total: number; hidden: number } {
  const byEncounter = new Map<number, ScribeItem>();
  for (const i of items) if (i.draft.encounterId) byEncounter.set(i.draft.encounterId, i);
  const keep = (r: Row) => (!type || r.type === type) && matches(r, query);

  const inProgress = items
    .filter((i) => progressRank(i.state) != null)
    .map((i) => draftRow(i, encounters.find((e) => e.id === i.draft.encounterId)))
    .filter(keep)
    .sort((a, b) => (progressRank(a.item!.state)! - progressRank(b.item!.state)!) || b.at - a.at);
  const shown = new Set(inProgress.map((r) => r.encounterId).filter((x): x is number => x != null));

  const saved: Row[] = [];
  for (const e of encounters) {
    if (shown.has(e.id)) continue;
    const mine = byEncounter.get(e.id);
    saved.push(mine ? draftRow(mine, e) : serverRow(e));
    shown.add(e.id);
  }
  // A draft saved here whose row the list hasn't caught up with yet (just saved, or listed before the refresh).
  for (const i of items) {
    if (progressRank(i.state) != null || !i.draft.encounterId || shown.has(i.draft.encounterId) || i.state.k === "empty") continue;
    saved.push(draftRow(i));
    shown.add(i.draft.encounterId);
  }
  const rows = saved.filter(keep).sort((a, b) => b.at - a.at);
  const total = inProgress.length + rows.length;
  const room = all ? Infinity : Math.max(0, FIRST_ROWS - inProgress.length);
  const visible = rows.slice(0, room);
  const groups: Group[] = DAY_GROUPS
    .map((title) => ({ title, rows: visible.filter((r) => dayGroup(r.at, now) === title) }))
    .filter((g) => g.rows.length);
  return { inProgress, groups, total, hidden: rows.length - visible.length };
}

/** "Each is deleted automatically after 7 days": the server's retention, read from the rows themselves. */
export function retentionDays(encounters: SavedEncounter[]): number {
  for (const e of encounters) {
    const made = Date.parse(e.created_at);
    const ends = e.expires_at ? Date.parse(e.expires_at) : NaN;
    if (made && ends && ends > made) return Math.max(1, Math.round((ends - made) / 86_400_000));
  }
  return 7;
}
