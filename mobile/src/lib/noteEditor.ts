// The notes editor page and what passes between it and the app.
/* eslint-disable @typescript-eslint/no-require-imports */
const PAGE: string = require("../shared/notes-editor-page.js");
/* eslint-enable @typescript-eslint/no-require-imports */

export type NoteEditorMessage = { type: "ready" } | { type: "change"; body: string } | { type: "body"; id: number; body: string };
export type NoteEditorHandle = {
  setContent: (body: string) => void;
  /** The note as it is in the editor now (what Save sends). */
  getBody: () => Promise<string>;
};

/** Answers to getBody, matched by id; one that never comes ends after 2 s. */
export function bodyRequests() {
  let next = 1;
  const waiting = new Map<number, (body: string) => void>();
  return {
    ask(send: (id: number) => void): Promise<string> {
      const id = next++;
      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => { waiting.delete(id); reject(new Error("The editor did not answer")); }, 2000);
        waiting.set(id, (body) => { clearTimeout(timer); resolve(body); });
        send(id);
      });
    },
    /** True when the message was an answer (and has been delivered). */
    answer(msg: NoteEditorMessage): boolean {
      if (msg.type !== "body") return false;
      waiting.get(msg.id)?.(msg.body);
      waiting.delete(msg.id);
      return true;
    },
  };
}

/** The page with this note in it (escaped so no note can close the script). */
export function editorPage(body: string, focus: boolean): string {
  const data = `window.__PA_NOTE__=${JSON.stringify(body || "").replace(/</g, "\\u003c")};window.__PA_FOCUS__=${focus ? "true" : "false"};`;
  return PAGE.replace("/*__PA__*/", () => data);
}
