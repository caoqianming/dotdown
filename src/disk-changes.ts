import { invoke } from "@tauri-apps/api/core";

export function pathKey(path: string) {
  return /^(?:[a-z]:|[\\/]{2})/i.test(path)
    ? path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
    : path.replace(/\/+$/, "") || "/";
}

export type WatchDirectory = (path: string, recursive: boolean, changed: () => void) => void;

/** Share notifications between tabs, the explorer and Git. Only probe currently used directories. */
export function monitorDirectories(collect: (watch: WatchDirectory) => void) {
  let busy = false;
  let forceNext = false;
  let hasWatches = false;
  async function check(force = false) {
    forceNext ||= force;
    if (busy || document.hidden) return;
    busy = true;
    const reconcile = forceNext;
    forceNext = false;
    try {
      const groups = new Map<string, { path: string; recursive: boolean; actions: Set<() => void> }>();
      collect((path, recursive, action) => {
        const key = recursive + ":" + pathKey(path);
        let group = groups.get(key);
        if (!group) {
          group = { path, recursive, actions: new Set() };
          groups.set(key, group);
        }
        group.actions.add(action);
      });
      const directories = [...groups.values()];
      if (!directories.length && !hasWatches) return;
      const changed = await invoke<number[]>("changed_directories", {
        directories: directories.map(({ path, recursive }) => ({ path, recursive })),
      }).catch(() => [...directories.keys()]);
      hasWatches = directories.length > 0;
      const actions = new Set<() => void>();
      for (const index of reconcile ? directories.keys() : changed) {
        for (const action of directories[index].actions) actions.add(action);
      }
      for (const action of actions) action();
    } finally {
      busy = false;
      if (forceNext && !document.hidden) void check();
    }
  }
  window.setInterval(() => void check(), 800);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void check(true); });
  void check();
  return () => void check(true);
}
