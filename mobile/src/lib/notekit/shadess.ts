// SSHADESS, the psychosocial screen for 12-and-older visits, as the
// website's SSHADESS sub-tab keeps it (public/js/shadess.js): eight domains
// of yes/no and free-text questions, each with a comment, a Skip, and a
// concern flag the website sets by itself when an answer matches a
// question's `concern_if` — never unset by a later answer, only by the
// physician's own flag button. POST /api/well-visit/shadess asks for an
// assessment from the domains filled in, or from dictation alone.
import DOMAINS from "@/reference/shadess-domains.json";

import { api } from "../api";

export type ShadessQuestion = { id: string; text: string; type: "yn" | "text"; placeholder?: string; concern_if?: boolean };
export type ShadessDomain = { key: string; label: string; icon: string; color: string; intro: string; questions: ShadessQuestion[] };
export const SHADESS_DOMAINS = DOMAINS as ShadessDomain[];

export type DomainAnswers = { questions: Record<string, string>; comment: string; concern: boolean; skipped: boolean };
export type ShadessAnswers = Record<string, DomainAnswers>;

const blankDomain = (): DomainAnswers => ({ questions: {}, comment: "", concern: false, skipped: false });
export const blankShadess = (): ShadessAnswers => Object.fromEntries(SHADESS_DOMAINS.map((d) => [d.key, blankDomain()]));

/** A domain's answer to one question, its concern flag set (never cleared) when the answer matches `concern_if`. */
export function answerShadess(answers: ShadessAnswers, domainKey: string, question: ShadessQuestion, value: string): ShadessAnswers {
  const domain = answers[domainKey] ?? blankDomain();
  const concern = domain.concern || (question.type === "yn" && question.concern_if === (value === "yes"));
  return { ...answers, [domainKey]: { ...domain, questions: { ...domain.questions, [question.id]: value }, concern } };
}

export const setShadessComment = (answers: ShadessAnswers, domainKey: string, comment: string): ShadessAnswers =>
  ({ ...answers, [domainKey]: { ...(answers[domainKey] ?? blankDomain()), comment } });

export const setShadessSkipped = (answers: ShadessAnswers, domainKey: string, skipped: boolean): ShadessAnswers =>
  ({ ...answers, [domainKey]: { ...(answers[domainKey] ?? blankDomain()), skipped } });

export const toggleShadessConcern = (answers: ShadessAnswers, domainKey: string): ShadessAnswers =>
  ({ ...answers, [domainKey]: { ...(answers[domainKey] ?? blankDomain()), concern: !(answers[domainKey]?.concern) } });

export type DomainPayload = { skipped: boolean; questions: { id: string; text: string; answer: string }[]; comment: string; concern: boolean };

/** Every domain, in order, with only the questions actually answered — as the website builds `domains` for the request. */
export function shadessDomainsPayload(answers: ShadessAnswers): Record<string, DomainPayload> {
  const out: Record<string, DomainPayload> = {};
  for (const d of SHADESS_DOMAINS) {
    const ans = answers[d.key] ?? blankDomain();
    const questions = d.questions
      .map((q) => ({ id: q.id, text: q.text, answer: ans.questions[q.id] ?? "" }))
      .filter((q) => q.answer !== "");
    out[d.key] = { skipped: ans.skipped, questions, comment: ans.comment, concern: ans.concern };
  }
  return out;
}

/** At least one domain has something to say, as the website requires before Generate will send. */
export function hasShadessData(answers: ShadessAnswers): boolean {
  return Object.values(shadessDomainsPayload(answers)).some((d) => !d.skipped && (d.questions.length > 0 || !!d.comment));
}

export function shadessBody(answers: ShadessAnswers, patientAge: string, patientGender: string, dictationText: string, model: string) {
  return {
    patientAge,
    patientGender,
    domains: shadessDomainsPayload(answers),
    dictationText: dictationText || null,
    model,
  };
}

export const writeShadess = (answers: ShadessAnswers, patientAge: string, patientGender: string, dictationText: string, model: string) =>
  api.post<{ success: boolean; assessment?: string; model?: string; error?: string }>(
    "/well-visit/shadess", shadessBody(answers, patientAge, patientGender, dictationText, model),
  );
