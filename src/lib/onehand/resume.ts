/**
 * Keeps the desktop "Find your size" flow alive across a page reload (F5, dev-server hot reload).
 * Only small, non-personal values are kept in this browser's localStorage (30 minutes): which step is open,
 * the chosen gender / finger and the id of the QR session. No photos, no measurements.
 */
export const SIZING_OPEN_KEY = "velia.sizing.open";
export const SIZING_STATE_KEY = "velia.sizing.state";
export const PAIR_SESSION_KEY = "velia.onehand.session";

/** `/test` keeps its own saved state so it never mixes with the main page. */
export function modeKey(key: string, test: boolean) {
  return test ? `${key}.test` : key;
}

const KEEP_MS = 30 * 60 * 1000;

export function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const box = JSON.parse(raw) as { t: number; v: T };
    if (!box || typeof box.t !== "number" || Date.now() - box.t > KEEP_MS) {
      window.localStorage.removeItem(key);
      return null;
    }
    return box.v;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify({ t: Date.now(), v: value }));
  } catch {
    /* storage unavailable: the flow just won't survive a reload */
  }
}

export function clearSizingResume(test = false) {
  try {
    window.localStorage.removeItem(modeKey(SIZING_OPEN_KEY, test));
    window.localStorage.removeItem(modeKey(SIZING_STATE_KEY, test));
    window.localStorage.removeItem(modeKey(PAIR_SESSION_KEY, test));
  } catch {
    /* ignore */
  }
}
