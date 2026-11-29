// The new chat's greeting: "Good morning", "Good afternoon" or "Good
// evening" with the person's first name, as on the website; without a name,
// "What can I help with?".

/** Morning before 12:00, afternoon from 12:00 to 17:00, evening after. */
export function partOfDay(now: Date): "morning" | "afternoon" | "evening" {
  const h = now.getHours();
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}

/** The first word of the account's name, or "" when there is none. */
export function firstName(name?: string | null): string {
  return String(name || "").trim().split(/\s+/)[0] || "";
}

export function greeting(name: string | null | undefined, now: Date = new Date()): string {
  const first = firstName(name);
  return first ? `Good ${partOfDay(now)}, ${first}` : "What can I help with?";
}
