/** Lets one tab at a time drive a run. */
export interface RunLocks {
  /** Resolves with a release function, or null when another tab holds this run. Release resolves once the lock is free. */
  hold(id: string): Promise<(() => Promise<void>) | null>;
}

const free = async () => {};

/** The browser's own locks, which also end when a tab closes or crashes. Without them every hold succeeds. */
export const browserLocks: RunLocks = {
  hold: (id) => new Promise((resolve) => {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) return resolve(free);
    let release!: () => void;
    const until = new Promise<void>((done) => { release = done; });
    const request: Promise<unknown> = Promise.resolve().then(() => locks.request(`softserve-run-${id}`, { ifAvailable: true }, (lock) => {
      if (!lock) return resolve(null);
      resolve(async () => { release(); await request.catch(free); });
      return until;
    }));
    request.catch(() => resolve(free));
  }),
};
