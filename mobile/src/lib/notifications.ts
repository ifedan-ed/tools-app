// The phone's own notifications (expo-notifications, local only: nothing is
// pushed, no push token is ever asked for). For now one thing: a recording
// transcribed while the app was away says so (lib/transcriptNotice.ts decides
// when, and what it says), and tapping it opens that recording's screen.
//
// Permission is asked once, the first time a recording is stopped with the app
// on screen — never at launch — and a no is kept: nothing is shown and nobody
// is asked again. On Android 13 and later, starting a recording that can carry
// on in the background has usually asked already (RecorderProvider); that
// answer stands too.
import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";

import { onSignOut } from "./session";
import { noticeFor, recordingFromNotice, setNoticeHandlers, shouldAskPermission } from "./transcriptNotice";
import type { Recording } from "./recordings";

// expo-notifications is in build 6 and later only. It is loaded on first use,
// inside try: on a binary without its native modules loading it throws, and
// the app goes on without notices (as build 5 does), never failing to start.
type NotificationsApi = typeof import("expo-notifications");
let api: NotificationsApi | null | undefined;
function N(): NotificationsApi | null {
  if (api === undefined) {
    try { api = require("expo-notifications") as NotificationsApi; } catch { api = null; }
  }
  return api;
}

const CHANNEL = "transcripts";
const ASKED = "pa:notify-asked";

let channelReady: Promise<unknown> | null = null;

// Android needs the channel before a notice can be shown — and, on Android 13,
// before the permission prompt will appear at all.
function ensureChannel() {
  const Notifications = N();
  if (Platform.OS !== "android" || !Notifications) return Promise.resolve();
  channelReady ??= Notifications.setNotificationChannelAsync(CHANNEL, {
    name: "Transcripts",
    description: "A recording transcribed while the app was in the background",
    importance: Notifications.AndroidImportance.DEFAULT,
  }).catch(() => { channelReady = null; });
  return channelReady;
}

async function askOnce() {
  const Notifications = N();
  if (!Notifications) return;
  try {
    const appState = AppState.currentState;
    if (appState !== "active") return;
    const askedBefore = !!(await AsyncStorage.getItem(ASKED));
    const now = await Notifications.getPermissionsAsync();
    if (!shouldAskPermission({ status: now.status, canAskAgain: now.canAskAgain, askedBefore, appState })) return;
    await AsyncStorage.setItem(ASKED, "1");
    await ensureChannel();
    await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  } catch { /* no notices, then: the app works the same without them */ }
}

async function post(rec: Recording) {
  const notice = noticeFor(rec, AppState.currentState);
  const Notifications = N();
  if (!notice || !Notifications) return;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: notice.id,
      content: { title: notice.title, body: notice.body, data: { rec: notice.rec }, sound: "default" },
      trigger: Platform.OS === "android" ? { channelId: CHANNEL } : null,
    });
  } catch { /* the Record screen and Scribe still show it */ }
}

// Signing out leaves no notice about the last person's recordings behind.
onSignOut(() => { N()?.dismissAllNotificationsAsync().catch(() => {}); });

let lastOpened = "";

function open(response: import("expo-notifications").NotificationResponse | null) {
  const Notifications = N();
  if (!Notifications || !response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  const rec = recordingFromNotice(response.notification.request.content.data);
  // The same tap can arrive twice on a cold start (as the last response and
  // through the listener): it opens the screen once.
  const key = `${response.notification.request.identifier}@${response.notification.date}`;
  if (!rec || key === lastOpened) return;
  lastOpened = key;
  Notifications.clearLastNotificationResponse();
  router.push({ pathname: "/record", params: { rec } });
}

/** Mounted once behind sign-in ((app)/_layout): lets recordings post their
 * notices while someone is signed in, and opens the recording a tapped one
 * is about — including the tap that launched the app. */
export function useTranscriptNotices() {
  useEffect(() => {
    setNoticeHandlers({ settled: (rec) => { post(rec); }, saved: () => { askOnce(); } });
    let sub: { remove(): void } | null = null;
    try {
      const Notifications = N();
      if (Notifications) {
        open(Notifications.getLastNotificationResponse());
        sub = Notifications.addNotificationResponseReceivedListener(open);
      }
    } catch { /* no notifications on this phone */ }
    return () => {
      setNoticeHandlers(null);
      sub?.remove();
    };
  }, []);
}
