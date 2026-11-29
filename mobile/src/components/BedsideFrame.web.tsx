// The Bedside page in the browser build: a sandboxed frame that talks back
// with postMessage.
import { useEffect, useRef } from "react";

import type { BedsideMessage } from "@/lib/bedside";

export function BedsideFrame({ html, onMessage }: { html: string; onMessage: (msg: BedsideMessage) => void }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const handler = useRef(onMessage);
  useEffect(() => { handler.current = onMessage; }, [onMessage]);
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const msg = (e.data as { pedsBedside?: BedsideMessage } | null)?.pedsBedside;
      if (msg) handler.current(msg);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);
  return (
    <iframe
      ref={frame}
      title="Bedside"
      srcDoc={html}
      sandbox="allow-scripts"
      style={{ flex: 1, width: "100%", height: "100%", border: 0, backgroundColor: "#f9fafb" }}
    />
  );
}
