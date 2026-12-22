// The addresses the phone hands the app, before the router reads them. The
// website's sign-in code as a web link (https://app.pedshub.com/qr#<code>)
// carries its code after "#", which no route can match: it becomes the
// approval screen's own address, as pedai://qr/<code> is. Everything else
// goes on as it came.
import { codeFromScan } from "@/lib/approveSignin";

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const code = /^https:/i.test(path) ? codeFromScan(path) : null;
  return code ? `/qr/${code}` : path;
}
