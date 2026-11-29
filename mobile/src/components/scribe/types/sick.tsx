// Sick Visit, the website's page (public/js/sickVisit.js): the Chief
// Complaint (needed) with Update ROS/PE — the systems it calls for, findings
// cleared — then the Review of Systems (All WNL, Clear, + Add system), the
// Physical Examination (All Normal, Clear, + Add system) and the Diagnoses
// (ICD-10), each the native editor the form had, unchanged. Listen In records
// the visit into the transcript; the note is written with all of it
// (lib/scribe/write.ts) — never by itself.
import { View } from "react-native";

import { DxPicker } from "@/components/notekit/DxPicker";
import { SystemsEditor } from "@/components/notekit/SystemsEditor";
import { Button } from "@/components/ui";
import { inferSystems, PE_LABELS, PE_SYSTEMS, ROS_LABELS, ROS_SYSTEMS } from "@/lib/notekit/systems";
import { sickOf } from "@/lib/scribe/details";
import type { SectionCtx, TypeSection } from "./index";

const setSick = (ctx: SectionCtx, patch: Record<string, unknown>) =>
  ctx.edit((cur) => ({ details: { ...cur.details, sick: { ...sickOf(cur), ...patch } } }));

export const sickSection: TypeSection = {
  patientFields: (ctx) => (
    <View style={{ flexDirection: "row" }}>
      <Button small kind="primary" icon="sparkles" label="Update ROS/PE" onPress={() => {
        const cc = ctx.draft.patient.cc.trim();
        const inferred = inferSystems(cc);
        setSick(ctx, { ros: inferred.ros, pe: inferred.pe, rosData: {}, peData: {} });
        if (cc) ctx.toast(`ROS/PE for: ${cc}`);
      }} />
    </View>
  ),
  body: (ctx) => {
    const s = sickOf(ctx.draft);
    return (
      <>
        <SystemsEditor title="Review of Systems" systems={s.ros} all={ROS_SYSTEMS} data={s.rosData} labels={ROS_LABELS}
          onChange={(data, systems) => setSick(ctx, { rosData: data, ros: systems })} />
        <SystemsEditor title="Physical Examination" systems={s.pe} all={PE_SYSTEMS} data={s.peData} labels={PE_LABELS}
          onChange={(data, systems) => setSick(ctx, { peData: data, pe: systems })} />
        <DxPicker value={s.dx} onChange={(dx) => setSick(ctx, { dx })} />
      </>
    );
  },
  tools: (d) => ({
    billing: { noteType: "sickvisit", patientAge: d.patient.age },
    dontMiss: { noteType: "sickvisit", patientAge: d.patient.age, chiefComplaint: d.patient.cc }, nextcloudType: "sick-visit",
  }),
};
