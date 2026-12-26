type Connection = {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string): Promise<T | null>;
  closeAsync(): Promise<void>;
};

export class StorageUnavailable extends Error {}

// Do not return a writable connection until the SQLCipher build and key both pass.
export async function unlock<T extends Connection>(db: T, key: string) {
  try {
    if (!/^[0-9a-f]{64}$/.test(key)) throw new StorageUnavailable();
    await db.execAsync(`PRAGMA key = "x'${key}'"`);
    const cipher = await db.getFirstAsync<{ cipher_version: string }>("PRAGMA cipher_version");
    if (!cipher?.cipher_version) throw new StorageUnavailable();
    await db.getFirstAsync("SELECT count(*) FROM sqlite_master");
    return db;
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
}
