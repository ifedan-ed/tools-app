// Ped AI's own look (the web app's palette: blue, a violet accent, Tailwind
// greys), so the app and the website feel like one.
export const colors = {
  bg: "#f9fafb",
  card: "#ffffff",
  border: "#e5e7eb",
  line: "rgba(17,24,39,0.08)",
  primary: "#2563eb",
  primaryDark: "#1d4ed8",
  primaryFg: "#ffffff",
  primarySoft: "#eff6ff",
  violet: "#7c3aed",
  text: "#1f2937",
  muted: "#6b7280",
  subtle: "#9ca3af",
  navy: "#111827",
  ok: "#10b981",
  okSoft: "#ecfdf5",
  // The Scribe's: green text on okSoft ("Transcript ready"), and the live recorder on navy — its level
  // meter, its pulsing dot, and amber for a pause or the last 5 minutes (amber on white for Don't miss).
  okFg: "#047857",
  levelOn: "#34d399",
  liveDot: "#f87171",
  amberOnNavy: "#fbbf24",
  amber: "#f59e0b",
  danger: "#ef4444",
  dangerSoft: "#fef2f2",
  dangerBd: "#fecaca",
  dangerFg: "#991b1b",
  warnBg: "#fef3c7",
  warnBd: "#fcd34d",
  warnFg: "#92400e",
  teal: "#0891b2",
  quoteBg: "#f0f9ff",
  quoteBd: "#38bdf8",
  // The chat's own tokens (the chat redesign; the same values as the
  // website's --chat-* properties in assistant.css).
  fill: "#f3f4f6", // question bubble, citation and sources pills, + tiles, code-block header
  strong: "#e5e7eb", // pressed rows, disabled Send
  hairline: "#e5e7eb", // borders and dividers
  ink: "#111827", // titles, icons, Stop, Done speaking
  sidebar: "#f9fafb", // the chats drawer, the lost-citations box, a code block's body
  secondary: "#4b5563", // pill text, and any text that sits on fill
  brandSoft: "#eff6ff", // the open chat in the drawer, the focused source
  dangerText: "#dc2626", // red that is read as text: Delete, End, "Save failed" (danger stays for fills and dots)
};

export const gutter = 16;
export const radius = 12;

/** A page's content on a wide window (a folding iPhone opened, an iPad): no wider than reads well, in the
 * middle. On a phone it changes nothing. For a page's contentContainerStyle, and the bars beneath it. */
export const page = { width: "100%", maxWidth: 720, alignSelf: "center" } as const;

export const shadow = {
  shadowColor: "#111827",
  shadowOpacity: 0.06,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 3 },
  elevation: 2,
};
