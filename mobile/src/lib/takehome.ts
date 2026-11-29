// Patient take home: a plain-language summary of the last answer, and
// sending it to a caregiver's email — the website's openPatientTakehome and
// its Send button (public/js/clinicalAssistant.js:2384-2439,2525-2539),
// posting the same two endpoints with the same body (email: the original
// sheet and the language shown, never the translated text).
import { api } from "./api";

export const generateTakehome = (answer: string) =>
  api.post<{ success: boolean; text?: string; error?: string }>("/clinical-assistant/patient-takehome", { answer });

// text is the sheet exactly as generateTakehome gave it (the server mails
// only sheets it wrote for this account); lang, when the sheet is shown
// translated, is that language, and the server translates its own copy.
export const emailTakehome = (to: string, text: string, lang?: string) =>
  api.post<{ success: boolean; error?: string }>("/clinical-assistant/patient-takehome/email", lang ? { to, text, lang } : { to, text });
