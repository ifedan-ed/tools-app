// The notes editor (the website's Tiptap, packed by scripts/sync-shared.js)
// in a web view. The browser build has its own (NoteEditor.web.tsx). It
// reports every change, and takes new content — a dictated note — from the
// screen through its handle.
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { WebView } from "react-native-webview";

import { bodyRequests, editorPage, type NoteEditorHandle, type NoteEditorMessage } from "@/lib/noteEditor";

export const NoteEditor = forwardRef<NoteEditorHandle, { initial: string; focus?: boolean; onMessage: (msg: NoteEditorMessage) => void }>(
  function NoteEditor({ initial, focus, onMessage }, ref) {
    const web = useRef<WebView>(null);
    // The page is built once: later content goes in through setContent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const html = useMemo(() => editorPage(initial, !!focus), []);
    const requests = useRef(bodyRequests()).current;
    useImperativeHandle(ref, () => ({
      setContent: (body: string) => { web.current?.injectJavaScript(`window.__paSetContent(${JSON.stringify(body).replace(/</g, "\\u003c")});true;`); },
      getBody: () => requests.ask((id) => web.current?.injectJavaScript(`window.__paGetBody(${id});true;`)),
    }));
    return (
      <WebView
        ref={web}
        originWhitelist={["*"]}
        source={{ html }}
        style={{ flex: 1, backgroundColor: "#ffffff" }}
        onMessage={(e) => {
          let msg: NoteEditorMessage;
          try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
          if (!requests.answer(msg)) onMessage(msg);
        }}
        onShouldStartLoadWithRequest={(req) => req.url === "about:blank" || req.url.startsWith("data:")}
        keyboardDisplayRequiresUserAction={false}
        hideKeyboardAccessoryView
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        allowsLinkPreview={false}
        overScrollMode="never"
      />
    );
  },
);
