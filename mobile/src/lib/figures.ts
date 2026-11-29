// Figures the assistant draws (the server's draw_figure tool): the model asks
// for a figure of a known type with parameters, and the server draws it. The
// server also renders each figure to two PNGs, 1000 px wide, one for a light
// screen and one for a dark one, and the app shows those with Image: SVG is
// for the website (react-native-svg draws only part of it, and differently
// on iPhone and Android), and HTML and Mermaid figures have no SVG at all.
//
// What the app keeps of a figure: its type, title and alt text, its size
// (for the aspect ratio), the two PNGs, and its spec (the canonical
// draw_figure arguments) — what a saved chat is sent, and what the server
// draws the figure again from. The SVGs are not kept.
//
// Each figure is recalled to the model in later turns as a line the server
// appends to that turn (`[figure shown: <type>, "<title>": <alt>]`); the
// question sends only {type, title, alt}, and the conversation budget counts
// those lines as the server does (figureBudgetChars).
import type { ChatMessage, Figure } from "./types";

/** At most this many figures on one message (history and saved chats). */
export const MAX_FIGURES = 4;
/** The server's limits on what history may carry for a figure. */
export const MAX_TYPE = 64;
export const MAX_TITLE = 90;
export const MAX_ALT = 400;

export type FigureScheme = "light" | "dark";

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isSize = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const isPng = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length % 4 === 0 && BASE64.test(v);

/**
 * The figures of a server response or a saved chat that the app can show:
 * each with its type, title, alt text, a size and both PNGs; anything else
 * is left out. At most MAX_FIGURES, and only the fields the app keeps.
 */
export function trustedFigures(list: unknown): Figure[] {
  if (!Array.isArray(list)) return [];
  const out: Figure[] = [];
  for (const f of list as Record<string, unknown>[]) {
    if (out.length >= MAX_FIGURES) break;
    if (!f || typeof f !== "object") continue;
    if (!isText(f.type) || !isText(f.title) || typeof f.alt !== "string" || !isSize(f.width) || !isSize(f.height)) continue;
    if (!isPng(f.png) || !isPng(f.png_dark)) continue;
    if (!f.spec || typeof f.spec !== "object" || Array.isArray(f.spec)) continue;
    out.push({
      type: f.type, title: f.title, alt: f.alt, width: f.width, height: f.height,
      ...(typeof f.form === "string" ? { form: f.form } : {}),
      spec: f.spec as Record<string, unknown>, png: f.png, png_dark: f.png_dark,
    });
  }
  return out;
}

/** The colour scheme figures are shown in: the app's own setting
 * (app.json's userInterfaceStyle), and the phone's only when the app follows
 * it ("automatic"). Unset is light, as it is for Expo. */
export function figureScheme(userInterfaceStyle: string | null | undefined, system: string | null | undefined): FigureScheme {
  if (userInterfaceStyle === "dark") return "dark";
  if (userInterfaceStyle === "automatic") return system === "dark" ? "dark" : "light";
  return "light";
}

/** The PNG for this scheme, as an Image source's uri. */
export function figureUri(figure: Figure, scheme: FigureScheme): string {
  return `data:image/png;base64,${scheme === "dark" ? figure.png_dark : figure.png}`;
}

/** What a screen reader says for a figure: its title, then its alt text (the title is drawn in the picture, not written under it). */
export function figureLabel(figure: Pick<Figure, "title" | "alt">): string {
  const alt = figure.alt.trim();
  return alt ? `${figure.title}. ${alt}` : figure.title;
}

/** Width over height, from the figure's own size. */
export function figureAspect(figure: Pick<Figure, "width" | "height">): number {
  return figure.width / figure.height;
}

/** What a turn's figures are sent as in history: {type, title, alt} each, within the server's limits. */
export function historyFigures(figures: Figure[] | undefined): { type: string; title: string; alt: string }[] {
  return (figures || []).slice(0, MAX_FIGURES).map((f) => ({
    type: f.type.slice(0, MAX_TYPE),
    title: f.title.slice(0, MAX_TITLE),
    alt: f.alt.slice(0, MAX_ALT),
  }));
}

/** One turn as the question's history carries it: its text, and its figures when it has any. */
export function historyTurn(m: ChatMessage): { role: "user" | "assistant"; content: string; figures?: { type: string; title: string; alt: string }[] } {
  const figures = historyFigures(m.figures);
  return { role: m.role, content: m.content, ...(figures.length ? { figures } : {}) };
}

/** The line the server appends to a turn for each figure, for the model. */
export function figureSummary(f: { type: string; title: string; alt: string }): string {
  return `[figure shown: ${f.type}, "${f.title}": ${f.alt}]`;
}

/** The characters (UTF-16 code units) a turn's figures add to the conversation, as the server counts them. */
export function figureBudgetChars(figures: Figure[] | undefined): number {
  return historyFigures(figures).reduce((n, f) => n + 1 + figureSummary(f).length, 0);
}

/** What a saved chat is sent for a message's figures: each as its spec only (the server draws it again). */
export function savedFigures(figures: Figure[] | undefined): { spec: Record<string, unknown> }[] {
  return (figures || []).slice(0, MAX_FIGURES).map((f) => ({ spec: f.spec }));
}
