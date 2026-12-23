import * as SecureStore from "expo-secure-store";

// Background refreshes run while the phone is locked. Items saved with the default
// (WHEN_UNLOCKED) accessibility cannot be read then, and SecureStore does not change
// the accessibility of an existing item, so values move once to a new key.
const OPTIONS: SecureStore.SecureStoreOptions = {keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK};
const nextKey = (key: string) => key + ".background";

/** Throws when the keychain is unavailable; null only means nothing is stored. */
export async function readBackgroundItem(key: string): Promise<string | null> {
  const current = await SecureStore.getItemAsync(nextKey(key), OPTIONS);
  if (current !== null) return current;
  const legacy = await SecureStore.getItemAsync(key);
  if (legacy !== null) {
    // The old copy is removed only after the new one is safely stored.
    await writeBackgroundItem(key, legacy).catch(error => console.warn("Secure item migration failed:", error));
  }
  return legacy;
}

export async function writeBackgroundItem(key: string, value: string) {
  await SecureStore.setItemAsync(nextKey(key), value, OPTIONS);
  await SecureStore.deleteItemAsync(key).catch(() => undefined);
}

export async function deleteBackgroundItem(key: string) {
  const results = await Promise.allSettled([
    SecureStore.deleteItemAsync(nextKey(key), OPTIONS),
    SecureStore.deleteItemAsync(key),
  ]);
  const failed = results.find(result => result.status === "rejected") as PromiseRejectedResult | undefined;
  if (failed) throw failed.reason;
}
