import type { RunState, Store } from "../types";

const DB = "softserve", RUNS = "runs";

const settled = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Saves runs in this browser. When that fails it keeps them in memory and `persistent` turns false. */
export function createStore(): Store & { readonly persistent: boolean } {
  /** A copy of what was saved here, read only once the disk has failed. */
  const memory = new Map<string, RunState>();
  let persistent = typeof indexedDB !== "undefined";
  let opening: Promise<IDBDatabase> | null = null;

  const open = () => (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(RUNS, { keyPath: "id" });
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => { opening = null; };
      db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }));

  async function disk<T>(mode: IDBTransactionMode, work: (runs: IDBObjectStore) => IDBRequest<T>): Promise<{ value: T } | null> {
    if (!persistent) return null;
    try {
      const tx = (await open()).transaction(RUNS, mode);
      const finished = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
      const [value] = await Promise.all([settled(work(tx.objectStore(RUNS))), finished]);
      return { value };
    } catch {
      persistent = false;
      return null;
    }
  }

  return {
    get persistent() { return persistent; },
    async save(s) {
      memory.set(s.id, structuredClone(s));
      await disk("readwrite", (runs) => runs.put(s));
    },
    async latest() {
      const saved = await disk<RunState[]>("readonly", (runs) => runs.getAll());
      const all = (saved ? saved.value : [...memory.values()]).filter((s) => s.version === 1);
      const newest = all.reduce<RunState | null>((a, b) => (a && a.updatedAt > b.updatedAt ? a : b), null);
      return newest && structuredClone(newest);
    },
    async remove(id) {
      memory.delete(id);
      await disk("readwrite", (runs) => runs.delete(id));
    },
  };
}
