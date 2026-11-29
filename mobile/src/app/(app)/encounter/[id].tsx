// A saved encounter's old address, kept for links: its Scribe note page,
// where it opens to be read, edited and finished (lib/scribe/routes.ts).
import { Redirect, useLocalSearchParams } from "expo-router";

import { encounterPage } from "@/lib/scribe/routes";

export default function EncounterRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={encounterPage(String(id)) as any} />;
}
