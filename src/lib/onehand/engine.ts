/**
 * Client for the one-hand measurement service (onehand-service/).
 *
 * The browser talks to the Next.js app only: next.config.ts rewrites
 *   /api/inspect, /api/session[/...]  ->  the Node service (default http://127.0.0.1:4185).
 * Logic ported from the validated /onehand pages (hand-engine.js, camera-guidance.mjs,
 * auto-capture.mjs, camera-recovery.mjs, capture-frame.mjs) without changing thresholds.
 */

export type HandSide = "left" | "right";
export type Gender = "male" | "female";
export type FingerKey = "little" | "ring" | "middle" | "index" | "thumb";

export type FingerSize = {
  size: number | null;
  status: string;
  also: number | null;
  /** where the finger sits inside its size band: 0 = smallest, 1 = largest (null when unknown) */
  pos?: number | null;
};

export type OneHandSession = {
  id: string;
  complete: boolean;
  completed: string[];
  next: { key: string; side: HandSide | "auto"; surface: string } | null;
  sizes: Record<HandSide, Record<FingerKey, FingerSize> | null> | null;
  processing: boolean;
  error: string | null;
  activity: { phase: string; at: number } | null;
  validated: boolean;
  skipped: boolean;
};

export type LiveCheck = {
  hand?: boolean;
  card?: boolean;
  spread?: boolean;
  flat?: boolean;
  framed?: boolean;
  pixelScale?: number;
  resolutionOK?: boolean;
  /** the four card corners, 0..1 in the visible camera view (live blur) */
  cardQuad?: number[][];
  /** which hand the camera sees (back of the hand up); null when it cannot tell */
  handSide?: HandSide | null;
  /** the background is too close in colour to the hand / to the card */
  handLowContrast?: boolean;
  cardLowContrast?: boolean;
  /** colour distance behind the numbers above (for tuning only) */
  handBgDelta?: number;
  cardBgDelta?: number;
  light?: "dark" | "bright" | "ok";
  /** fingers where a ring band is visible (the customer is wearing a ring) */
  ringFingers?: FingerKey[];
  ringMax?: number;
  /** band score of each finger (for tuning: open the camera page with ?debug=1) */
  ringScores?: Partial<Record<FingerKey, number>>;
  lightLevel?: number;
};

/* ------------------------------ HTTP ------------------------------ */

function explain(status: number, text: string): string {
  const ngrok = text.match(/ERR_NGROK_\d+/);
  if (ngrok) return `ngrok blocked this request (${ngrok[0]}). Check the ngrok dashboard for this error code.`;
  if (/ngrok/i.test(text)) return "ngrok showed its own page instead of the app. Reload the page and accept the ngrok notice.";
  if (status === 404 || status === 405 || status === 502 || status === 500)
    return `The measurement service is not reachable (HTTP ${status}${text ? ": " + text.replace(/\s+/g, " ").slice(0, 60) : ""}). Check that \`npm run onehand\` is running, then try again.`;
  return `The server returned an unexpected reply (HTTP ${status}${text ? ": " + text.replace(/\s+/g, " ").slice(0, 80) : ""}).`;
}

export async function fetchJSON<T>(
  url: string,
  init?: RequestInit,
  { timeoutMs = 600000, signal, timeoutMessage = "The request took too long. Please retry." }: { timeoutMs?: number; signal?: AbortSignal; timeoutMessage?: string } = {},
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      headers: { "ngrok-skip-browser-warning": "1", ...(init?.headers ?? {}) },
      signal: controller.signal,
      cache: "no-store",
    });
    let data: { error?: string } & Record<string, unknown>;
    let text = "";
    try {
      text = await response.clone().text();
      data = JSON.parse(text);
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw new Error(explain(response.status, text));
    }
    if (!response.ok) throw new Error(data.error || "The photo could not be measured.");
    return data as T;
  } catch (error) {
    if (timedOut) throw new Error(timeoutMessage);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

/** "auto": no hand chosen, the photo tells which hand it is. */
/** the sessions this page opened: they are ended together when the customer closes the sizing window */
const openedSessions = new Set<string>();

export const createSession = (hand: HandSide | "auto", gender: Gender) =>
  fetchJSON<OneHandSession>(
    "/api/session",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "onehand", hand, gender }) },
    { timeoutMs: 15000 },
  ).then((created) => {
    openedSessions.add(created.id);
    return created;
  });

/** End a session on the service: a phone that is still connected to it sees "session expired". */
export const endSession = (id: string) => {
  openedSessions.delete(id);
  try {
    fetch(`/api/session/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});
  } catch {
    /* nothing to do */
  }
};

/** The computer closed the sizing window: end every session it opened (plus the ones given). */
export const endAllSessions = (extra: (string | null | undefined)[] = []) => {
  for (const id of new Set([...openedSessions, ...extra.filter((id): id is string => !!id)])) endSession(id);
};

export const getSession = (id: string) => fetchJSON<OneHandSession>(`/api/session/${id}`, {}, { timeoutMs: 15000 });

/** The phone pressed Continue: tell the desktop which finger was chosen ("done:ring"; plain "done" when none). */
export const publishDone = (id: string, finger?: FingerKey) => publishActivity(id, finger ? `done:${finger}` : "done");
/** The finger the phone chose, read from the activity of a session. */
export function doneFinger(activity: { phase: string } | null | undefined): FingerKey | null {
  const m = activity?.phase.match(/^done:(thumb|index|middle|ring|little)$/);
  return m ? (m[1] as FingerKey) : null;
}

/** Clear the measurement of a session (the phone is about to take a new photo for it). */
export const resetSession = (id: string) => fetchJSON<OneHandSession>(`/api/session/${id}/reset`, { method: "POST" }, { timeoutMs: 8000 });

/** The computer asks the phone to open its camera again ("pc:retake:middle"). */
export const publishRetake = (id: string, finger: FingerKey) => publishActivity(id, `pc:retake:${finger}`);
export function retakeFinger(activity: { phase: string } | null | undefined): FingerKey | null {
  const m = activity?.phase.match(/^pc:retake:(thumb|index|middle|ring|little)$/);
  return m ? (m[1] as FingerKey) : null;
}

export const publishActivity = (id: string, phase: string) =>
  fetchJSON<OneHandSession>(
    `/api/session/${id}/activity`,
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phase }) },
    { timeoutMs: 8000 },
  );

/* --------------------------- image encoding --------------------------- */

export type Crop = { x: number; y: number; width: number; height: number };

export function coverCrop(width: number, height: number, displayWidth: number, displayHeight: number): Crop {
  if (![width, height, displayWidth, displayHeight].every((v) => Number.isFinite(v) && v > 0)) {
    throw new Error("Invalid camera dimensions");
  }
  const target = displayWidth / displayHeight;
  const source = width / height;
  const cropWidth = source > target ? height * target : width;
  const cropHeight = source > target ? height : width / target;
  return { x: (width - cropWidth) / 2, y: (height - cropHeight) / 2, width: cropWidth, height: cropHeight };
}

type Drawable = HTMLVideoElement | HTMLCanvasElement | ImageBitmap;

function dims(source: Drawable) {
  const video = source as HTMLVideoElement;
  return { w: video.videoWidth || (source as HTMLCanvasElement).width, h: video.videoHeight || (source as HTMLCanvasElement).height };
}

function frameHasPixels(data: Uint8ClampedArray): boolean {
  let maximum = 0;
  let total = 0;
  let count = 0;
  const stride = Math.max(1, Math.floor(data.length / 4 / 12000)) * 4;
  for (let i = 0; i < data.length; i += stride) {
    const value = Math.max(data[i], data[i + 1], data[i + 2]);
    maximum = Math.max(maximum, value);
    total += value;
    count++;
  }
  return count > 0 && maximum > 8 && total / count > 1;
}

/** Materialise the pixels while the camera is live (avoids black frames on mobile browsers). */
export function freezeFrame(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("The photo could not be read.");
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (!frameHasPixels(pixels.data)) throw new Error("The camera returned a black frame. Keep the camera open and retry.");
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

function drawCropped(source: Drawable, box: { width: number; height: number }, limit: number) {
  const { w, h } = dims(source);
  if (!w || !h) throw new Error("The photo could not be read.");
  const crop = coverCrop(w, h, box.width, box.height);
  const ratio = Math.min(1, limit / Math.max(crop.width, crop.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(crop.width * ratio);
  canvas.height = Math.round(crop.height * ratio);
  canvas.getContext("2d")?.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  return { canvas, crop, ratio };
}

/** One camera frame as a canvas, cropped to what the user sees on screen (max 2400 px). */
export function canvasPhoto(source: Drawable, video: HTMLVideoElement): HTMLCanvasElement {
  const box = video.getBoundingClientRect();
  return freezeFrame(drawCropped(source, box, 2400).canvas);
}

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The camera frame could not be encoded. Please restart the camera."))), "image/jpeg", 0.92),
  );

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("The photo could not be read."));
    reader.readAsDataURL(blob);
  });

/** Send the (three) frames; the server takes the median width per finger. */
export async function measurePhoto(frames: HTMLCanvasElement[], sessionId: string): Promise<OneHandSession> {
  const encoded: string[] = [];
  for (const canvas of frames) encoded.push(await blobToBase64(await toBlob(canvas)));
  return fetchJSON<OneHandSession>(
    `/api/session/${sessionId}/measure`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frames: encoded }) },
    { timeoutMs: 300000, timeoutMessage: "Measurement timed out. Please retry with a clear photo." },
  );
}

/** Live check of the camera view (hand, card, spread, flat, framed). */
export async function inspectFrame(video: HTMLVideoElement, options: { signal?: AbortSignal; maxSide?: number } = {}): Promise<LiveCheck> {
  const { canvas, crop, ratio } = drawCropped(video, video.getBoundingClientRect(), options.maxSide || 960);
  const blob = await toBlob(canvas);
  const data = await fetchJSON<LiveCheck>(
    "/api/inspect",
    { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob },
    { timeoutMs: 15000, signal: options.signal, timeoutMessage: "The camera check took too long. Retrying automatically; hold the phone steady." },
  );
  if (data.pixelScale) {
    data.resolutionOK = (data.pixelScale * Math.min(1, 2400 / Math.max(crop.width, crop.height))) / ratio >= 3;
  }
  return data;
}

/* ------------------------- level / auto-capture ------------------------- */

export type Level = { angle: number; x: number; y: number };

export function phoneLevel(beta: number, gamma: number, screenAngle = 0): Level | null {
  if (![beta, gamma, screenAngle].every(Number.isFinite)) return null;
  const b = (beta * Math.PI) / 180;
  const g = (gamma * Math.PI) / 180;
  const a = (screenAngle * Math.PI) / 180;
  const z = Math.cos(b) * Math.cos(g);
  const angle = (Math.acos(Math.min(1, Math.abs(z))) * 180) / Math.PI;
  const gx = Math.sin(g);
  const gy = Math.sin(b) * Math.cos(g);
  const x = gx * Math.cos(a) + gy * Math.sin(a);
  const y = -gx * Math.sin(a) + gy * Math.cos(a);
  return { angle, x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
}

export const MAX_CAPTURE_TILT = 3;
export const MAX_ORIENTATION_AGE_MS = 1000;

export function captureAngleAllowed(level: Level | null, observedAt: number, now: number): boolean {
  return (
    !!level &&
    Number.isFinite(level.angle) &&
    level.angle >= 0 &&
    level.angle <= MAX_CAPTURE_TILT &&
    Number.isFinite(observedAt) &&
    now >= observedAt &&
    now - observedAt <= MAX_ORIENTATION_AGE_MS
  );
}

export class AutoCaptureGate {
  private good = 0;
  private lastInspection = -Infinity;
  private started: number | null = null;
  private triggered = false;
  constructor(private checks = 2, private countdownMs = 3000, private maxAge = 2500) {}
  reset() {
    this.good = 0;
    this.lastInspection = -Infinity;
    this.started = null;
    this.triggered = false;
  }
  observe(good: boolean, now: number) {
    if (!good) {
      this.reset();
      return;
    }
    this.good++;
    this.lastInspection = now;
  }
  fresh(now: number) {
    return this.good >= this.checks && now >= this.lastInspection && now - this.lastInspection <= this.maxAge;
  }
  tick(now: number, angleReady: boolean): { remaining: number | null; fire: boolean; leftMs: number } {
    if (!angleReady || (this.good > 0 && now - this.lastInspection > this.maxAge)) {
      this.reset();
      return { remaining: null, fire: false, leftMs: 0 };
    }
    if (!this.fresh(now) || this.triggered) return { remaining: null, fire: false, leftMs: 0 };
    if (this.started === null) this.started = now;
    const leftMs = this.countdownMs - (now - this.started);
    const remaining = Math.ceil(leftMs / 1000);
    if (remaining <= 0) {
      this.triggered = true;
      return { remaining: 0, fire: true, leftMs: 0 };
    }
    return { remaining, fire: false, leftMs };
  }
}

/** The three photos are taken at 1.5 s, 0.75 s and 0 s before the end of the countdown. */
export const preFrameDue = (leftMs: number, taken: number) => (taken === 0 && leftMs <= 1500) || (taken === 1 && leftMs <= 750);

export function cameraCaptureAllowed(o: { angleReady: boolean; streamReady: boolean; capturing: boolean; visible: boolean; inspectionReady: boolean }) {
  return !!(o.angleReady && o.streamReady && !o.capturing && o.visible && o.inspectionReady);
}

export function liveCheckMessage(check: LiveCheck): string {
  if (!check.hand) return "No hand detected. Show the whole hand and all five fingers.";
  if (!check.card) return "Card not detected. Keep all four edges visible above the fingertips.";
  if (!check.framed) return "Keep the whole hand and card away from the edges of the camera view.";
  if (!check.resolutionOK) return "Move the phone a little closer while keeping the whole hand and card visible.";
  if (!check.spread) return "Separate your fingers gently so their edges do not touch.";
  if (!check.flat) return "Keep the reference card flat and photograph it directly from above.";
  return "Position checks passed. Hold still and keep the phone at 3° or less.";
}

/* ------------------------------ sizes view ------------------------------ */

export const FINGER_LABEL: Record<FingerKey, string> = {
  index: "Index finger",
  middle: "Middle finger",
  ring: "Ring finger",
  little: "Little finger",
  thumb: "Thumb",
};

/** Order used on screen (little finger first, thumb last). */
export const FINGER_ORDER: FingerKey[] = ["little", "ring", "middle", "index", "thumb"];

export type SizeRow = {
  finger: FingerKey;
  label: string;
  size: number | null;
  /** big text: "6", or "–" when we have no size */
  display: string;
  /** the second size when the finger sits between two sizes (smaller first) */
  between: [number, number] | null;
  note: string;
  bestFit: boolean;
  outOfRange: boolean;
};

/**
 * Best fit, from the size table: inside its size band a finger is "comfortable" when it sits in the "ok" part of the band
 * (the fit split of the table: 18% loose, 66% ok, 16% tight, so from 0.18 to 0.84 of the band). The finger closest to the
 * middle of that zone is the best fit, whatever the size (US 6, 8, 10 or 12). A second finger is a best fit too when it is
 * almost as close. No badge when no finger is in or very near the zone. The thumb is left out (least reliable measurement).
 */
const COMFORT_CENTER = 0.51;
const BEST_MAX = 0.45; // farther than this from the middle of the zone = clearly loose or tight, never "best fit"
const BEST_TIE = 0.08; // a second finger this close to the first one is a best fit as well (about 0.5 mm)
function bestFingers(sizes: Record<FingerKey, FingerSize>): Set<FingerKey> {
  const scored = FINGER_ORDER.filter((finger) => finger !== "thumb")
    .map((finger) => ({ finger, r: sizes[finger] }))
    .filter(({ r }) => r?.size != null && r.also == null && typeof r.pos === "number")
    .map(({ finger, r }) => ({ finger, score: Math.abs((r.pos as number) - COMFORT_CENTER) }))
    .sort((a, b) => a.score - b.score);
  const best = new Set<FingerKey>();
  if (scored.length === 0 || scored[0].score > BEST_MAX) return best;
  best.add(scored[0].finger);
  if (scored[1] && scored[1].score <= BEST_MAX && scored[1].score - scored[0].score <= BEST_TIE) best.add(scored[1].finger);
  return best;
}

/**
 * Turns the service reply into the rows shown on phone and desktop.
 * "Best fit" marks the finger (or two fingers) closest to the comfort zone of the size table (see bestFingers).
 */
export function sizeRows(session: OneHandSession): { hand: HandSide; rows: SizeRow[] } | null {
  const hand = (["right", "left"] as const).find((side) => session.sizes?.[side]);
  const sizes = hand ? session.sizes?.[hand] : null;
  if (!hand || !sizes) return null;
  const bestSet = bestFingers(sizes);
  const rows = FINGER_ORDER.map((finger): SizeRow => {
    const r = sizes[finger];
    const outOfRange = /-range$/.test(r?.status ?? "");
    let note = "Should feel comfortable.";
    if (r?.size == null) {
      note =
        r?.status === "above-range" || r?.status === "below-range"
          ? "One more step needed to find your size."
          : r?.status === "not-measured"
              ? "Not measured. To wear your Velia on this finger, retake the photo."
              : "Outside sizes 6 to 12.";
    } else if (r.also != null) {
      // between two sizes: the choice (snug or a little loose) is explained on the result screen, once another method was tried
      note = "";
    }
    return {
      finger,
      label: FINGER_LABEL[finger],
      size: r?.size ?? null,
      display: r?.size != null ? (r.also != null ? `${Math.min(r.size, r.also)} or ${Math.max(r.size, r.also)}` : String(r.size)) : "–",
      between: r?.size != null && r.also != null ? [Math.min(r.size, r.also), Math.max(r.size, r.also)] : null,
      note,
      bestFit: bestSet.has(finger),
      outOfRange,
    };
  });
  return { hand, rows };
}
