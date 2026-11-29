// A file on the phone as a part of a form upload. The app's fetch is Expo's
// (React Native's own is only used with EXPO_PUBLIC_USE_RN_FETCH), and it
// reads a file part through bytes(), with its name and type; React Native's
// { uri, name, type } part makes it throw before anything is sent, which the
// recordings took for a missing connection and waited on for good.
import { File } from "expo-file-system";

export function filePart(uri: string, name: string, type: string) {
  const file = new File(uri);
  return { name, type, bytes: () => file.bytes() };
}
