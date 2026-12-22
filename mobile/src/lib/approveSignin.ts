// "Approve a sign-in": signing a computer's browser in to Tools from this
// phone (tools-go docs/signin.md, "Signing in with the phone"). The website
// shows a QR code and the same 8 characters under it; the QR holds
// pedai://qr/<code>, this app's own address. The app scans it
// (components/QrScanner.tsx), the phone's own camera app opens the app at the
// approval screen with it, or the code is typed here. The app reads what
// asked (/api/auth/signin/qr/inspect), the person checks the two words, and
// approves or denies (/qr/answer). Only this app's own session may do
// either: the server refuses any other.

import { api } from "@/lib/api";

/** What the server says about the browser asking. */
export type SignInRequest = {
  words: string;
  /** "Chrome on Windows". */
  browser: string;
  ip: string;
  /** The browser is on this phone's network (same IPv4 address or IPv6 /64). */
  same_network: boolean;
  created_at: string;
  expires_in: number;
};

// Crockford's base 32 without I, L, O, U: the alphabet the server makes
// codes from (tools-go internal/signin/qrcode.go).
const CODE = /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/;
// The addresses the website's QR may hold: the app's own, or the website's
// page for it (https://app.pedshub.com/qr#<code>), which the phone's camera
// app always opens. Both are read, so the website can change over at any time.
const LINK = /^(?:pedai:\/\/qr\/|https:\/\/app\.pedshub\.com\/qr\/?#)([^/?#\s]+)\/?$/i;

/**
 * The code in what was typed or opened: "abcd-2345", "ABCD 2345" or
 * pedai://qr/ABCD2345. Letters people type for digits are read as the
 * digits (O as 0, I and L as 1), as the server reads them. Anything else is
 * null: never a guess sent to the server.
 */
export function codeFrom(text: string): string | null {
  let raw = (text || "").trim();
  const link = LINK.exec(raw);
  if (link) {
    try { raw = decodeURIComponent(link[1]); } catch { return null; } // a stray %
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null; // another app's or site's address
  const code = raw.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return CODE.test(code) ? code : null;
}

/** The code in a QR code the camera read: only the website's own,
 * pedai://qr/<code> or its web link. Bare characters in a QR are somebody else's. */
export function codeFromScan(data: string): string | null {
  return LINK.test((data || "").trim()) ? codeFrom(data) : null;
}

/** "ABCD-2345", as the website prints it. */
export function shown(code: string): string {
  return code.slice(0, 4) + "-" + code.slice(4);
}

export const readRequest = (code: string) => api.post<SignInRequest>("/auth/signin/qr/inspect", { code });
export const answerRequest = (code: string, approve: boolean) =>
  api.post<{ status: "approved" | "denied" }>("/auth/signin/qr/answer", { code, approve });
