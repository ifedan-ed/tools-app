// The phone's shelf for the saved cache (lib/cachePersister): one file per
// entry in `<cache>/query-cache/`, each encrypted with AES-256-GCM
// (expo-crypto) under a key of this install kept in the Keychain / Keystore
// (expo-secure-store, as the sign-in tokens are). What people read in the
// app (their name, their chats, their resources, Scribe's notes of patients'
// visits) is therefore never on the phone as plain text, and signing out deletes the
// key with the files, so even a file left behind cannot be read.
//
// The cache folder, not documents: it is a copy of what the server holds,
// the system may clear it when the phone runs out of space (the app then
// loads again from the server), and it is never put in iCloud backups.
//
// expo-crypto 57.0.3 (with AES), expo-file-system 57.0.7 and
// expo-secure-store 57.0.4 are in every build an update from this line
// reaches (iPhone builds 9 and 10, the Google Play bundle), so this goes out
// over the air.
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import type { Shelf } from "./cachePersister";

const KEY_NAME = "cache-key";
// Readable after the phone's first unlock since it started, so a start in the
// background (a recording's notification, Scribe's background recording) still opens the cache.
const KEY_OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

const folder = () => new Directory(Paths.cache, "query-cache");
const file = (name: string) => new File(folder(), name);

// The key, read once per run. `null`: none yet (a fresh install, or signed
// out since); a write makes one. A failed read (the Keychain locked) is not
// "none": then this run neither reads nor writes, rather than making a new
// key that would orphan every saved file.
let key: Promise<AESEncryptionKey | null> | null = null;
function loadKey(): Promise<AESEncryptionKey | null> {
  key ??= SecureStore.getItemAsync(KEY_NAME, KEY_OPTIONS).then((saved) => (saved ? AESEncryptionKey.import(saved, "base64") : null));
  key.catch(() => { key = null; });
  return key;
}
async function keyForWriting(): Promise<AESEncryptionKey> {
  const k = await loadKey();
  if (k) return k;
  const made = await AESEncryptionKey.generate();
  await SecureStore.setItemAsync(KEY_NAME, await made.encoded("base64"), KEY_OPTIONS);
  key = Promise.resolve(made);
  return made;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const cacheShelf: Shelf = {
  async get(name) {
    try {
      const f = file(name);
      if (!f.exists) return null;
      const k = await loadKey();
      if (!k) return null;
      const sealed = AESSealedData.fromCombined(await f.bytes());
      return decoder.decode(await aesDecryptAsync(sealed, k));
    } catch {
      // Damaged, or sealed under a key since deleted: as if it weren't there.
      return null;
    }
  },
  async set(name, text) {
    const k = await keyForWriting();
    const sealed = await aesEncryptAsync(encoder.encode(text), k);
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    // Written beside the old one, then moved over it, so a write cut short
    // (the app killed) never leaves half a file under the entry's name.
    const part = file(`${name}.part`);
    part.write(await sealed.combined());
    part.moveSync(file(name), { overwrite: true });
  },
  async remove(name) {
    const f = file(name);
    if (f.exists) f.delete();
  },
  async names() {
    const dir = folder();
    if (!dir.exists) return [];
    return dir.list().filter((e): e is File => e instanceof File).map((f) => f.name);
  },
  async clear() {
    key = null;
    const dir = folder();
    if (dir.exists) dir.delete();
    await SecureStore.deleteItemAsync(KEY_NAME, KEY_OPTIONS);
  },
};
