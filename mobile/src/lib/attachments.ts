// Photos attached to a question, as the website sends them: up to four
// PNG/JPEG/WebP images, 5 MiB each and 10 MiB in all, as base64. A photo is
// made smaller on the phone first (longest side 1600 px, JPEG), which keeps
// a camera picture well inside those limits.
import { Platform } from "react-native";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

import type { Attachment } from "./types";

export const MAX_PICTURES = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL = 10 * 1024 * 1024;
const LONGEST_SIDE = 1600;

export function bytesOf(a: Attachment): number {
  const pad = a.dataBase64.endsWith("==") ? 2 : a.dataBase64.endsWith("=") ? 1 : 0;
  return (a.dataBase64.length * 3) / 4 - pad;
}

export function pictureUri(a: Attachment): string {
  return `data:${a.mimeType};base64,${a.dataBase64}`;
}

async function shrink(asset: ImagePicker.ImagePickerAsset, n: number): Promise<Attachment> {
  // The size is read from the decoded picture (turned upright already), not
  // from the picker, and both sides are given: a browser can't work one out.
  let image = await ImageManipulator.manipulate(asset.uri).renderAsync();
  const longest = Math.max(image.width, image.height);
  if (longest > LONGEST_SIDE) {
    const scale = LONGEST_SIDE / longest;
    image = await ImageManipulator.manipulate(image)
      .resize({ width: Math.round(image.width * scale), height: Math.round(image.height * scale) })
      .renderAsync();
  }
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
  if (!saved.base64) throw new Error("The photo couldn't be read");
  const base = (asset.fileName || "").replace(/\.[a-z0-9]+$/i, "");
  return { dataBase64: saved.base64.replace(/^data:[^,]*,/, ""), mimeType: "image/jpeg", name: `${base || `photo-${n}`}.jpg` };
}

/** Photos from the library or the camera, made ready to send; [] when the person cancels. */
export async function pickPictures(from: "library" | "camera", room: number): Promise<Attachment[]> {
  if (room <= 0) return [];
  let result: ImagePicker.ImagePickerResult;
  if (from === "camera") {
    const allowed = await ImagePicker.requestCameraPermissionsAsync();
    if (!allowed.granted) throw new Error("Camera access is off — allow it in Settings");
    result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 });
  } else {
    result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"], allowsMultipleSelection: room > 1, selectionLimit: room, quality: 1, orderedSelection: true,
    });
  }
  if (result.canceled || !result.assets?.length) return [];
  const out: Attachment[] = [];
  for (const [i, asset] of result.assets.slice(0, room).entries()) out.push(await shrink(asset, i + 1));
  return out;
}

/** Why these can't all go with one question, or null when they can. */
export function overLimit(list: Attachment[]): string | null {
  if (list.length > MAX_PICTURES) return `Up to ${MAX_PICTURES} photos with one question`;
  if (list.some((a) => bytesOf(a) > MAX_BYTES)) return "A photo is too large (5 MB each)";
  if (list.reduce((sum, a) => sum + bytesOf(a), 0) > MAX_TOTAL) return "The photos are too large together (10 MB)";
  return null;
}

export const canUseCamera = Platform.OS !== "web";

// Photos chosen on the Assistant page ride along to the new chat that asks
// the question; route parameters are no place for them. The key is also the
// app's word that the question was asked in the app: a link from outside
// (pedai://chat/new?q=…) has none, and null comes back for it.
const handoff = new Map<string, Attachment[]>();
export function stashPictures(list: Attachment[]): string {
  const key = Math.random().toString(36).slice(2);
  handoff.set(key, list);
  return key;
}
export function takePictures(key?: string): Attachment[] | null {
  const list = key ? handoff.get(key) : undefined;
  if (!key || !list) return null;
  handoff.delete(key);
  return list;
}
