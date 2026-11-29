// Where the app keeps its server address and session token: the Keychain /
// Keystore on phones (expo-secure-store), localStorage on the web build.
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

const web = Platform.OS === "web";

export async function load(key: string): Promise<string | null> {
  if (web) {
    try { return globalThis.localStorage?.getItem(`pa:${key}`) ?? null; } catch { return null; }
  }
  return SecureStore.getItemAsync(key);
}

export async function save(key: string, value: string): Promise<void> {
  if (web) {
    try { globalThis.localStorage?.setItem(`pa:${key}`, value); } catch { /* private mode */ }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function remove(key: string): Promise<void> {
  if (web) {
    try { globalThis.localStorage?.removeItem(`pa:${key}`); } catch { /* ignore */ }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

// The iPhone's Keychain outlives a deleted app; the app's own storage does
// not. A sign-in found by a fresh install (nothing in that storage yet) is
// whoever had the app before, and is forgotten. An update from before this
// check has its cache there, and stays signed in.
const INSTALLED = "pa:installed";
export async function forgetLeftovers(): Promise<void> {
  if (web) return;
  try {
    if (await AsyncStorage.getItem(INSTALLED)) return;
    if (!(await AsyncStorage.getAllKeys()).length) await Promise.all([remove("token"), remove("server")]);
    await AsyncStorage.setItem(INSTALLED, "1");
  } catch { /* storage unreadable: the sign-in stays as it is */ }
}
