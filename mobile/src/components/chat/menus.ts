// What each chat menu holds, as data, so the three never drift (and a test
// can read them without drawing anything). Owner decisions: the + menu keeps
// Export PDF (the whole chat) and Download transcript; Patient take home is
// on each answer's action row (ActionRow), not here; the header's ⋯ is Rename, Pin / Unpin
// and Delete only; a drawer row's long-press is Rename, Pin / Unpin, Export
// PDF and Delete — the same four as that row's VoiceOver actions.
import type { IconName } from "../Icon";

export type MenuItem = {
  key: string;
  label: string;
  icon: IconName;
  /** A second line under the label. */
  sub?: string;
  disabled?: boolean;
  danger?: boolean;
};

export type PlusItemKey = "camera" | "photos" | "exportPdf" | "transcript" | "returnSends";

/** The + menu: Camera and Photos (the two tiles), then the rows, then the Return key switch. */
export function plusMenuItems({ photos, maxPhotos, hasAnswer, isAdmin, canCamera = true }: {
  photos: number; maxPhotos: number; hasAnswer: boolean; isAdmin: boolean; canCamera?: boolean;
}): (MenuItem & { key: PlusItemKey })[] {
  const full = photos >= maxPhotos;
  const photoSub = full ? `${maxPhotos} of ${maxPhotos} photos` : undefined;
  const items: (MenuItem & { key: PlusItemKey })[] = [];
  if (canCamera) items.push({ key: "camera", label: "Camera", icon: "camera", disabled: full, sub: photoSub });
  items.push({ key: "photos", label: "Photos", icon: "image", disabled: full, sub: photoSub });
  items.push({ key: "exportPdf", label: "Export PDF", icon: "filePdf", disabled: !hasAnswer, sub: hasAnswer ? undefined : "Ask a question first" });
  if (isAdmin) items.push({ key: "transcript", label: "Download transcript", icon: "download", disabled: !hasAnswer });
  items.push({ key: "returnSends", label: "Return key sends", icon: "check", sub: "Off: Return adds a new line" });
  return items;
}

export type ChatItemKey = "rename" | "pin" | "exportPdf" | "delete";

/** The header's ⋯: Rename, Pin / Unpin, Delete. */
export function chatMenuItems({ pinned }: { pinned: boolean }): (MenuItem & { key: ChatItemKey })[] {
  return [
    { key: "rename", label: "Rename", icon: "edit" },
    { key: "pin", label: pinned ? "Unpin" : "Pin", icon: pinned ? "pinFill" : "pin" },
    { key: "delete", label: "Delete", icon: "trash", danger: true },
  ];
}

/** A drawer row's long-press (and its accessibility actions): Rename, Pin / Unpin, Export PDF, Delete. */
export function rowMenuItems({ pinned }: { pinned: boolean }): (MenuItem & { key: ChatItemKey })[] {
  return [
    { key: "rename", label: "Rename", icon: "edit" },
    { key: "pin", label: pinned ? "Unpin" : "Pin", icon: pinned ? "pinFill" : "pin" },
    { key: "exportPdf", label: "Export PDF", icon: "filePdf" },
    { key: "delete", label: "Delete", icon: "trash", danger: true },
  ];
}
