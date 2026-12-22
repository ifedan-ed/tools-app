// Sick Visit, the website's page (public/js/sickVisit.js): the Chief
// Complaint (needed) with Update ROS/PE. Refreshing the suggested systems
// preserves the findings already entered. The Review of Systems,
// Physical Examination and Diagnoses
// (ICD-10), each the native editor the form had, unchanged. Listen In records
// the visit into the transcript; the note is written with all of it
// (lib/scribe/write.ts) — never by itself.
import { View } from "react-native";

import { DxPicker } from "@/components/notekit/DxPicker";
import { SystemsEditor } from "@/components/notekit/SystemsEditor";
import { Button } from "@/components/ui";
import { inferSystems, PE_LABELS, PE_SYSTEMS, retainFindings, ROS_LABELS, ROS_SYSTEMS } from "@/lib/notekit/systems";
import { sickOf } from "@/lib/scribe/details";
import type { SectionCtx, TypeSection } from "./index";

const setSick = (ctx: SectionCtx, patch: Record<string, unknown>) =>
  ctx.edit((cur) => ({ details: { ...cur.details, sick: { ...sickOf(cur), ...patch } } }));

export const sickSection: TypeSection = {
  patientFields: (ctx) => (
    <View style={{ flexDirection: "row" }}>
      <Button small kind="primary" icon="sparkles" label="Update ROS/PE" onPress={() => {
        if (!ctx.draft.patient.cc.trim()) {
          ctx.toast("Add the chief complaint first");
          return;
        }
        ctx.edit((cur) => {
          const sick = sickOf(cur);
          const suggested = inferSystems(cur.patient.cc.trim());
          const ros = retainFindings(suggested.ros, sick.ros, sick.rosData);
          const pe = retainFindings(suggested.pe, sick.pe, sick.peData);
          return { details: { ...cur.details, sick: { ...sick, ros, pe } } };
        });
        ctx.toast("Updated ROS/PE. Existing findings kept.");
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
