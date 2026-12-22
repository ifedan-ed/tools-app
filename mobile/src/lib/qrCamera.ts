// The phone's camera for the QR scanner (components/QrScanner.tsx), or null
// on a build made without it. expo-camera is a native module, in store
// builds from 1.0.6 on; an older build that is sent this JavaScript has none
// and only offers the typed code, as before. So the package is loaded only
// once its native half is known to be there: importing it at the top of a
// file would stop the app on such a build. (The require sits in a try, which
// Metro takes as optional: the older builds' line has no such package.)
import { requireOptionalNativeModule } from "expo";

export type QrCamera = Pick<typeof import("expo-camera"), "CameraView" | "useCameraPermissions">;

let camera: QrCamera | null | undefined;

export function qrCamera(): QrCamera | null {
  if (camera === undefined) {
    camera = null;
    if (requireOptionalNativeModule("ExpoCamera")) {
      try { camera = require("expo-camera") as QrCamera; } catch { /* typing the code is left */ }
    }
  }
  return camera;
}
