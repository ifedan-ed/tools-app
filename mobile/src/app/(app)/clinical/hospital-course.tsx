// The old address of the hospital-course form, kept for links and bookmarks: a new note
// of its type on its Scribe page (lib/scribe/routes.ts clinicalPage).
import { useState } from "react";
import { Redirect } from "expo-router";

import { clinicalPage } from "@/lib/scribe/routes";

export default function ClinicalRedirect() {
  const [href] = useState(() => clinicalPage("hospital-course"));
  return <Redirect href={href as any} />;
}
