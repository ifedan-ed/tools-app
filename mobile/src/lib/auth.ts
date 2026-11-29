// The server's address, as typed on the sign-in screen ("Use a different
// address"): https unless it says otherwise, no trailing slash. Signing in
// itself is lib/signin.ts.
export function normalizeServer(input: string): string {
  let s = input.trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  return s.replace(/\/+$/, "");
}
