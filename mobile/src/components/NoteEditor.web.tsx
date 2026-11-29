// The notes editor in the browser build: the same page in a sandboxed frame,
// talking back with postMessage.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";

import { bodyRequests, editorPage, type NoteEditorHandle, type NoteEditorMessage } from "@/lib/noteEditor";

export const NoteEditor = forwardRef<NoteEditorHandle, { initial: string; focus?: boolean; onMessage: (msg: NoteEditorMessage) => void }>(
  function NoteEditor({ initial, focus, onMessage }, ref) {
    const frame = useRef<HTMLIFrameElement | null>(null);
    const handler = useRef(onMessage);
    useEffect(() => { handler.current = onMessage; }, [onMessage]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const html = useMemo(() => editorPage(initial, !!focus), []);
    const requests = useRef(bodyRequests()).current;
    useImperativeHandle(ref, () => ({
      setContent: (body: string) => { frame.current?.contentWindow?.postMessage({ pedsNoteSet: { body } }, "*"); },
      getBody: () => requests.ask((id) => frame.current?.contentWindow?.postMessage({ pedsNoteGet: id }, "*")),
    }));
    useEffect(() => {
      const listen = (e: MessageEvent) => {
        if (e.source !== frame.current?.contentWindow) return;
        const msg = (e.data as { pedsNote?: NoteEditorMessage } | null)?.pedsNote;
        if (msg && !requests.answer(msg)) handler.current(msg);
      };
      window.addEventListener("message", listen);
      return () => window.removeEventListener("message", listen);
    }, [requests]);
    return <iframe ref={frame} title="Note" srcDoc={html} sandbox="allow-scripts" style={{ flex: 1, width: "100%", height: "100%", border: 0, backgroundColor: "#ffffff" }} />;
  },
);
