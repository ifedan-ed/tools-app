// The browser build, which only the tests run: a stand-in for the phone's
// camera. A test describes the phone in window.testCamera before the page
// opens (none: a build without the camera) and hands the scanner what the
// camera would have read with window.testCamera.scan(text). (A .ts file: Metro
// takes qrCamera.ts before a qrCamera.web.tsx.)
import { createElement, useEffect, useState } from "react";
import { View } from "react-native";

import type { QrCamera } from "./qrCamera";

type Permission = { granted: boolean; canAskAgain: boolean };
type TestCamera = {
  permission: Permission;
  /** What the person answers each time the phone asks. */
  answer: Permission;
  asked: number;
  /** The camera's picture is on, and its light. */
  on?: boolean;
  torch?: boolean;
  fail?: () => void;
  scan?: (data: string) => void;
};
declare global {
  interface Window { testCamera?: TestCamera }
}

function useCameraPermissions() {
  const phone = window.testCamera!;
  const [permission, set] = useState(phone.permission);
  const get = async () => { set({ ...phone.permission }); return phone.permission; };
  const ask = async () => { phone.asked += 1; phone.permission = phone.answer; return get(); };
  return [permission, ask, get];
}

function CameraView({ style, enableTorch, onBarcodeScanned, onMountError }: any) {
  useEffect(() => {
    Object.assign(window.testCamera!, {
      on: true,
      torch: !!enableTorch,
      scan: (data: string) => onBarcodeScanned({ data, type: "qr" }),
      fail: () => onMountError({ message: "no camera" }),
    });
    return () => { window.testCamera!.on = false; };
  });
  return createElement(View, { style, testID: "camera" });
}

export function qrCamera(): QrCamera | null {
  return window.testCamera ? ({ CameraView, useCameraPermissions } as unknown as QrCamera) : null;
}
