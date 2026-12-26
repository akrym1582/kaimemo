import { mode } from "./mode";
import * as Crypto from "expo-crypto";
import * as vault from "expo-secure-store";
import { openDatabaseAsync } from "expo-sqlite";
import { identity } from "./session";

import { requireNativeModule } from "expo";
import { StorageUnavailable, unlock, reconcile } from "./cipher";
export { StorageUnavailable };
async function open(file: string, key: string) {
  return unlock(await openDatabaseAsync(file, { useNewConnection: true }), key);
}
const pointer = "registration.current";
const scopeFor = (family: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${identity()}:${family}`);
export async function purgeExcept(ids: string[] = []) {
  const allowed = await Promise.all(ids.map(scopeFor));
  await reconcile(
    await vault.getItemAsync(pointer),
    allowed,
    async (scope) => {
      const slot = `database.${scope}`;
      await vault.deleteItemAsync(slot);
      if ((await vault.getItemAsync(slot)) !== null) throw new StorageUnavailable();
    },
    async (scope) => {
      await requireNativeModule("KaimemoDevice").eraseRegistration(scope);
    },
    () => vault.deleteItemAsync(pointer),
  );
}
export async function saveRegistration(family: string, label: string) {
  try {
    await purgeExcept([family]);
    const scope = await scopeFor(family);
    await vault.setItemAsync(pointer, scope);
    const file = `${scope}.db`,
      slot = `database.${scope}`;
    let key = await vault.getItemAsync(slot);
    if (!key) {
      key = Array.from(await Crypto.getRandomBytesAsync(32), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      await vault.setItemAsync(slot, key, { requireAuthentication: false });
    }
    const db = await open(file, key);
    try {
      await db.execAsync(
        "CREATE TABLE IF NOT EXISTS registration(id INTEGER PRIMARY KEY, label TEXT NOT NULL)",
      );
      await db.runAsync("INSERT OR REPLACE INTO registration VALUES(1,?)", label);
    } finally {
      await db.closeAsync();
    }
    if (mode === "e2e") {
      const wrong = (key.startsWith("0") ? "1" : "0") + key.slice(1);
      const unexpected = await open(file, wrong).catch(() => null);
      if (unexpected) {
        await unexpected.closeAsync();
        throw new StorageUnavailable();
      }
    }
    const reopened = await open(file, key);
    try {
      const row = await reopened.getFirstAsync<{ label: string }>(
        "SELECT label FROM registration WHERE id=1",
      );
      if (row?.label !== label) throw new StorageUnavailable();
    } finally {
      await reopened.closeAsync();
    }
  } catch {
    throw new StorageUnavailable();
  }
}
