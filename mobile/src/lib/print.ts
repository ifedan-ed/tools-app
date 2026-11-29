// A PDF from HTML, where the phone can make one. expo-print is in the newer
// App Store build (build 6) only, so it is reached here — and only here — as
// an optional native module: requireOptionalNativeModule("ExpoPrint") is the
// module on build 6 and null on build 5 and in the browser build. The
// package itself is never imported by name: it isn't in the package set the
// older build's over-the-air updates are made from. Every caller handles
// null by offering the text instead ("Share as text").
import { requireOptionalNativeModule } from "expo";

/** What expo-print's native module offers (expo-print's Print.types.d.ts). */
export type ExpoPrintModule = {
  printToFileAsync(options: { html: string; width?: number; height?: number; base64?: boolean }): Promise<{ uri: string; numberOfPages?: number }>;
};

// Tests hand in a stand-in; undefined means "ask the binary".
let override: ExpoPrintModule | null | undefined;

/** The phone's PDF maker, or null where there is none (build 5, the browser). */
export function printModule(): ExpoPrintModule | null {
  if (override !== undefined) return override;
  try {
    return requireOptionalNativeModule<ExpoPrintModule>("ExpoPrint");
  } catch {
    return null;
  }
}

/** Whether this phone can make a PDF. */
export function canPrintPdf(): boolean {
  return !!printModule()?.printToFileAsync;
}

/** The PDF's file, or null where there is no PDF maker. */
export async function pdfFromHtml(html: string): Promise<string | null> {
  const mod = printModule();
  if (!mod?.printToFileAsync) return null;
  const made = await mod.printToFileAsync({ html });
  return made?.uri || null;
}

/** For tests: the module to use instead of the binary's (undefined: the binary's again). */
export function setPrintModuleForTests(mod: ExpoPrintModule | null | undefined) {
  override = mod;
}
