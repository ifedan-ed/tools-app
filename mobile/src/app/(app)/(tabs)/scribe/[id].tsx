// A Scribe note's page: /scribe/<draft id>, or /scribe/enc-<id> for a saved
// encounter not yet on this phone. ?focus=transcript opens it typing ("Paste
// or type").
import { useLocalSearchParams } from "expo-router";

import { ScribePage } from "@/components/scribe/ScribePage";

export default function ScribeNote() {
  const { id, focus } = useLocalSearchParams<{ id: string; focus?: string }>();
  return <ScribePage id={String(id)} focus={focus} />;
}
