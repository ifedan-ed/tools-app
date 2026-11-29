// The browser build has no react-native-webview: a diagram, chart or
// display equation shows as its raw code, as the phone shows it offline.
import { CodeBlock } from "./CodeBlock";
import type { RichKind } from "./richHtml";

export function RichBlock({ kind, source, language }: { kind: RichKind; source: string; language: string }) {
  return <CodeBlock code={source} language={language || (kind === "math" ? "tex" : kind)} />;
}
