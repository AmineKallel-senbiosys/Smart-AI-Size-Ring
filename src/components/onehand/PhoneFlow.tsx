"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import "./camera-privacy.css";
import { HandIllustration } from "@/components/onehand/HandIllustration";
import { HandPhoto } from "@/components/onehand/HandPhoto";
import {
  AutoCaptureGate,
  cameraCaptureAllowed,
  canvasPhoto,
  captureAngleAllowed,
  getSession,
  inspectFrame,
  liveCheckMessage,
  measurePhoto,
  phoneLevel,
  preFrameDue,
  publishActivity,
  publishDone,
  resetSession,
  retakeFinger,
  sizeRows,
  type FingerKey,
  type HandSide,
  type Level,
  type OneHandSession,
} from "@/lib/onehand/engine";

type Phase = "loading" | "missing" | "intro" | "camera" | "processing" | "result" | "error";

const TIPS: [string, string][] = [
  ["Use a standard-size card", "The data on your card is protected. Nothing is saved."],
  ["Place the card above your fingertips", "Keep all four edges of the card visible and flat on the same surface as your hand."],
  ["Back of the hand toward the camera", "Rest your palm lightly on the surface and gently spread all five fingers."],
  ["Don't press too hard", "Putting too much pressure on your fingers can make them look wider and can impact the result."],
  ["Lay your phone flat", "Hold the phone directly above, level within 3°. The photo is taken automatically."],
];

/**
 * CHECKPOINT: live card blur that follows the detected card (inside only, the border stays sharp).
 * Set to false to go back to the fixed blurred band over the card guide.
 */
const LIVE_CARD_BLUR = false;
const CARD_BLUR_INNER = 0.86;

function cardClip(quad: number[][]): string | null {
  if (!Array.isArray(quad) || quad.length !== 4) return null;
  const cx = quad.reduce((sum, p) => sum + p[0], 0) / 4;
  const cy = quad.reduce((sum, p) => sum + p[1], 0) / 4;
  return quad
    .map((p) => `${((cx + (p[0] - cx) * CARD_BLUR_INNER) * 100).toFixed(2)}% ${((cy + (p[1] - cy) * CARD_BLUR_INNER) * 100).toFixed(2)}%`)
    .join(", ");
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestOrientation(): Promise<string | null> {
  const Ctor = globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  try {
    if (typeof Ctor?.requestPermission === "function") {
      const result = await Ctor.requestPermission();
      if (result !== "granted") return "Motion access was declined. Enable it in your browser settings to take the photo.";
    }
  } catch {
    return "Motion access was declined. Enable it in your browser settings to take the photo.";
  }
  return null;
}

async function takeFrame(track: MediaStreamTrack, video: HTMLVideoElement) {
  type ImageCaptureCtor = new (track: MediaStreamTrack) => { takePhoto(): Promise<Blob> };
  const IC = (window as unknown as { ImageCapture?: ImageCaptureCtor }).ImageCapture;
  if (IC) {
    try {
      const bitmap = await createImageBitmap(await new IC(track).takePhoto());
      try {
        return canvasPhoto(bitmap, video);
      } finally {
        bitmap.close();
      }
    } catch {
      /* fall back to the live frame */
    }
  }
  return canvasPhoto(video, video);
}

/** Figma phone frames are 393 x 740: lay them out in that space and scale it to the real screen. */
const DESIGN_W = 393;
const DESIGN_H = 740;
const PHONE_INTRO_SRC = "/velia/phone-intro.jpg?v=2";
const PHONE_THUMB_SRC = "/velia/card-s.png";

function useStage() {
  const [box, setBox] = useState({ scale: 1, top: 0 });
  useEffect(() => {
    const fit = () => {
      const scale = Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H);
      setBox({ scale, top: Math.max(0, (window.innerHeight - DESIGN_H * scale) / 2) });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return box;
}

/** A photo from public/ with a drawn fallback underneath until the file exists. */
function PhotoSlot({ src, className, children }: { src: string; className: string; children?: ReactNode }) {
  const [ok, setOk] = useState(true);
  return (
    <div className={className}>
      {children}
      {ok && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="ohc-photo" onError={() => setOk(false)} />
      )}
    </div>
  );
}

function RingPending() {
  return (
    <svg className="ohc-spin" width="20" height="20" viewBox="0 0 20 20" aria-hidden>
      <circle cx="10" cy="10" r="8" fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="2" />
      <path d="M10 2a8 8 0 0 1 8 8" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function RingDone({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden>
      <circle cx="10" cy="10" r="10" fill="#26a100" />
      <path d="M5.8 10.4l3 3 5.4-6" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const same = (a: boolean[], b: boolean[]) => a.length === b.length && a.every((v, i) => v === b[i]);

type PhoneFlowProps = {
  sessionId: string | null;
  /** /test: the phone ends on the Recommended size page (no "Continue" to the methods) */
  test?: boolean;
  /** used on the website itself (no QR code): called with the finished measurement */
  onDone?: (session: OneHandSession, finger: FingerKey) => void;
  /** the finger selected on the sizes page when it opens */
  initialFinger?: FingerKey;
  /** used on the website itself: leave the camera flow and go back to the website */
  onExit?: () => void;
  /** a retake: the finger and size shown before. The phone then says "thank you" and compares the two sizes. */
  previous?: { finger: FingerKey; display: string; hand?: HandSide };
};

function PhoneFlowInner({ sessionId, onDone, initialFinger, previous, test = false }: PhoneFlowProps) {
  const [thanked, setThanked] = useState(false);
  const [phase, setPhase] = useState<Phase>(sessionId ? "loading" : "missing");
  const [session, setSession] = useState<OneHandSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState<boolean[]>([false, false, false]);
  const [count, setCount] = useState<number | null>(null);
  const [taking, setTaking] = useState(false);
  const [liveMessage, setLiveMessage] = useState("Starting the camera…");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraKey, setCameraKey] = useState(0);
  const [bubble, setBubble] = useState<{ x: number; y: number; angle: number } | null>(null);
  const [needsMotion, setNeedsMotion] = useState(false);
  const [checkMs, setCheckMs] = useState<number | null>(null);
  const [selected, setSelected] = useState<FingerKey | null>(initialFinger ?? null);
  // no finger is selected for the customer: they choose it themselves
  const [examples, setExamples] = useState(false);
  const [sentToDesktop, setSentToDesktop] = useState(false);
  // the computer chose a finger / pressed Continue: the phone hands over ("Let's continue on your computer")
  const [pcTook, setPcTook] = useState<FingerKey | null>(null);
  const [cardClipPath, setCardClipPath] = useState<string | null>(null);
  const [wrongHand, setWrongHand] = useState<HandSide | null>(null);
  // retake: the hand in front of the camera is not the one measured the first time
  const [otherHand, setOtherHand] = useState<HandSide | null>(null);
  const previousHandRef = useRef<HandSide | null>(previous?.hand ?? null);
  // the background (table...) looks too much like the hand or the card
  const [bgIssue, setBgIssue] = useState<"hand" | "card" | "both" | "cardMissing" | null>(null);
  // the room is too dark or too bright
  const [lightIssue, setLightIssue] = useState<"dark" | "bright" | null>(null);
  // a ring is visible on the hand: it must come off before the photo
  const [ringIssue, setRingIssue] = useState<FingerKey[] | null>(null);
  // ?debug=1 on the camera page: show what the ring check sees (for tuning)
  const [ringDebug, setRingDebug] = useState<string | null>(null);
  const expectedHandRef = useRef<HandSide | null>(null);

  const stage = useStage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // one fully good check (all 3 green points) starts the 3 s countdown at once, and a check may be up to 7 s old: over a tunnel (ngrok) one check takes 2 to 4 s
  const gateRef = useRef(new AutoCaptureGate(1, 3000, 7000));
  const levelRef = useRef<Level | null>(null);
  const observedAtRef = useRef(-Infinity);
  const noSensorRef = useRef(false);
  const capturingRef = useRef(false);
  const preFramesRef = useRef<HTMLCanvasElement[]>([]);
  const checkRef = useRef<[boolean, boolean, boolean]>([false, false, false]);
  const phaseRef = useRef<Phase>(phase);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    expectedHandRef.current = session?.next?.side === "left" || session?.next?.side === "right" ? session.next.side : null;
  }, [session]);

  /* load the session the QR code points to */
  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    getSession(sessionId)
      .then((next) => {
        if (!alive) return;
        setSession(next);
        setPhase(next.complete ? "result" : "intro");
      })
      .catch((e: Error) => {
        if (!alive) return;
        setError(e.message);
        setPhase("missing");
      });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  /* the computer closed its window, or the 20 minutes are over: the session is gone, tell the customer */
  useEffect(() => {
    if (!sessionId || phase === "loading" || phase === "missing") return;
    let alive = true;
    const check = () =>
      getSession(sessionId).catch((e: Error) => {
        if (alive && /expired/i.test(e.message)) {
          setError(null);
          setPhase("missing");
        }
      });
    const timer = setInterval(check, 3000);
    const visible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [sessionId, phase === "loading" || phase === "missing"]);

  /* tell the desktop what this phone is doing ("Phone connected") */
  useEffect(() => {
    if (!sessionId) return;
    const send = () => {
      if (document.hidden) return;
      const p = phaseRef.current;
      const name = p === "intro" ? "guide" : p === "camera" ? "camera" : p === "processing" ? "processing" : null;
      if (name) publishActivity(sessionId, name).catch(() => {});
    };
    send();
    const timer = setInterval(send, 5000);
    return () => clearInterval(timer);
  }, [sessionId, phase]);

  /* camera, level sensor, live checks and automatic capture */
  useEffect(() => {
    if (phase !== "camera" || !sessionId) return;
    let alive = true;
    let inspecting = false;
    let missedChecks = 0;
    let lowHand = 0;
    let lowCard = 0;
    let badLight = 0;
    let ringHits = 0;
    let ringClear = 0;
    let ringOn = false;
    let ringList: FingerKey[] = [];
    let cardMisses = 0;
    let maxSide = 960;
    let lastVideoTime = -1;
    let lastFrameAt = performance.now();
    let controller: AbortController | null = null;
    let activeCapture: { invalid: boolean } | null = null;
    const gate = gateRef.current;
    gate.reset();
    preFramesRef.current = [];
    checkRef.current = [false, false, false];
    noSensorRef.current = !matchMedia("(pointer:coarse)").matches;
    setCameraError(null);
    setCardClipPath(null);
    setWrongHand(null);
    setChecks([false, false, false]);
    setCount(null);
    setLiveMessage("Starting the camera. Please hold still…");

    const angleOk = () => (noSensorRef.current ? true : captureAngleAllowed(levelRef.current, observedAtRef.current, performance.now()));
    const fail = (message: string) => {
      setError(message);
      setPhase("error");
    };

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } },
          audio: false,
        });
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const track = stream.getVideoTracks()[0];
        const capabilities = track.getCapabilities?.() as { focusMode?: string[] } | undefined;
        if (capabilities?.focusMode?.includes("continuous")) {
          track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
        }
        lastFrameAt = performance.now();
        setLiveMessage("Checking the hand and card. The photo is taken automatically.");
      } catch {
        if (alive) setCameraError("Camera unavailable. Allow camera access (this page needs https), then try again.");
      }
    })();

    const onOrientation = (e: DeviceOrientationEvent) => {
      const screenAngle = Number(screen.orientation?.angle || (window as unknown as { orientation?: number }).orientation || 0);
      const next = phoneLevel(e.beta ?? NaN, e.gamma ?? NaN, screenAngle);
      if (!next) return;
      noSensorRef.current = false;
      levelRef.current = next;
      observedAtRef.current = performance.now();
      if (activeCapture && next.angle > 3) activeCapture.invalid = true;
    };
    window.addEventListener("deviceorientation", onOrientation);

    const capture = async () => {
      const video = videoRef.current;
      const stream = streamRef.current;
      if (!video || !stream) return;
      if (
        !cameraCaptureAllowed({
          angleReady: angleOk(),
          streamReady: !!video.videoWidth,
          capturing: capturingRef.current,
          visible: !document.hidden,
          inspectionReady: gate.fresh(performance.now()),
        })
      )
        return;
      capturingRef.current = true;
      setTaking(true);
      const active = { invalid: false };
      activeCapture = active;
      try {
        const track = stream.getVideoTracks()[0];
        const frames = preFramesRef.current.slice(0, 2);
        const total = 3;
        preFramesRef.current = [];
        while (frames.length < total) {
          frames.push(frames.length === total - 1 ? await takeFrame(track, video) : canvasPhoto(video, video));
          if (!angleOk() || active.invalid || document.hidden) {
            gate.reset();
            setCount(null);
            return;
          }
          if (frames.length < total) await sleep(300);
        }
        setPhase("processing");
        let wake: WakeLockSentinel | undefined;
        try {
          wake = await navigator.wakeLock?.request("screen");
        } catch {
          /* optional */
        }
        try {
          const next = await measurePhoto(frames, sessionId);
          setSession(next);
          if (next.complete) setPhase("result");
          else fail("We couldn't measure this photo. Please try again.");
        } finally {
          await wake?.release().catch(() => {});
        }
      } catch (e) {
        fail((e as Error).message || "The photo could not be measured. Please try again.");
      } finally {
        activeCapture = null;
        capturingRef.current = false;
        setTaking(false);
      }
    };

    const tick = setInterval(() => {
      if (!alive) return;
      const now = performance.now();
      const angle = angleOk();
      const [c0, c1, c2] = checkRef.current;
      const shown = [c0, c1, angle && c2];
      setChecks((prev) => (same(prev, shown) ? prev : shown));
      // live level: the bubble moves 1 px per degree of tilt (3 degrees stays inside the small ring)
      const lvl = levelRef.current;
      if (lvl && now - observedAtRef.current <= 1000) {
        const distance = Math.min(45, lvl.angle);
        const magnitude = Math.hypot(lvl.x, lvl.y);
        const next = {
          x: magnitude ? Math.round((lvl.x / magnitude) * distance * 10) / 10 : 0,
          y: magnitude ? Math.round((lvl.y / magnitude) * distance * 10) / 10 : 0,
          angle: Math.round(lvl.angle * 10) / 10,
        };
        setBubble((prev) => (prev && prev.x === next.x && prev.y === next.y && prev.angle === next.angle ? prev : next));
      } else setBubble(null);
      setNeedsMotion(!noSensorRef.current && now - observedAtRef.current > 2500);
      if (capturingRef.current || !streamRef.current) return;
      const step = gate.tick(now, angle && !document.hidden);
      setCount(step.remaining === null ? null : Math.max(1, step.remaining));
      if (step.remaining === null) preFramesRef.current = [];
      else if (step.leftMs > 0 && preFrameDue(step.leftMs, preFramesRef.current.length)) {
        try {
          const v = videoRef.current;
          if (v?.videoWidth) preFramesRef.current.push(canvasPhoto(v, v));
        } catch {
          /* the frame is taken again at capture time */
        }
      }
      if (step.fire) void capture();
    }, 100);

    const inspect = setInterval(async () => {
      const video = videoRef.current;
      if (!alive || !streamRef.current || inspecting || capturingRef.current || document.hidden) return;
      if (!video?.videoWidth || video.readyState < 2) return;
      const started = performance.now();
      controller = new AbortController();
      inspecting = true;
      try {
        const check = await inspectFrame(video, { signal: controller.signal, maxSide });
        if (!alive || capturingRef.current) return;
        const took = performance.now() - started;
        const stale = took > 6000;
        setCheckMs(Math.round(took / 100) / 10);
        if (LIVE_CARD_BLUR) setCardClipPath(check.card && check.cardQuad ? cardClip(check.cardQuad) : null);
        const expected = expectedHandRef.current;
        const wrong = expected && check.handSide && check.handSide !== expected ? check.handSide : null;
        setWrongHand(wrong);
        const prevHand = previousHandRef.current;
        setOtherHand(prevHand && check.handSide && check.handSide !== prevHand ? check.handSide : null);
        // same background problem on 2 checks in a row before we warn (one noisy frame must not flash the alert)
        lowHand = check.handLowContrast ? lowHand + 1 : 0;
        lowCard = check.cardLowContrast ? lowCard + 1 : 0;
        // hand found but no card for ~4.5 s in a row: very often the card blends into a similar or patterned table
        cardMisses = check.hand && !check.card ? cardMisses + 1 : 0;
        badLight = check.light && check.light !== "ok" ? (badLight > 0 ? badLight + 1 : 1) : 0;
        // a ring on 2 checks in a row = alert; 2 clean checks in a row = gone (one noisy check never flips it)
        if (!check.hand) {
          ringHits = 0;
          ringClear = 0;
          ringOn = false;
        } else if (check.ringFingers) {
          if (check.ringFingers.length > 0) {
            ringHits++;
            ringClear = 0;
            ringList = check.ringFingers;
          } else {
            ringClear++;
            ringHits = 0;
          }
          if (ringHits >= 2) ringOn = true;
          if (ringClear >= 2) ringOn = false;
        }
        const ring = !wrong && ringOn;
        if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug")) {
          setRingDebug(
            check.ringScores
              ? Object.entries(check.ringScores).map(([f, v]) => `${f} ${v}`).join(" · ")
              : check.hand ? "ring check: no data (restart npm run onehand)" : "ring check: no hand",
          );
        }
        setRingIssue(ring ? ringList : null);
        const light = !wrong && badLight >= 2 && check.light && check.light !== "ok" ? check.light : null;
        setLightIssue(light);
        const bg =
          !wrong && !light
            ? lowHand >= 2 || lowCard >= 2
              ? lowHand >= 2 && lowCard >= 2 ? "both" : lowCard >= 2 ? "card" : "hand"
              : cardMisses >= 3 ? "cardMissing" : null
            : null;
        setBgIssue(bg);
        const flags: [boolean, boolean, boolean] = wrong || bg || light || ring
          ? [false, false, false]
          : [
              check.hand === true && check.card === true && check.framed === true && check.resolutionOK === true,
              check.spread === true,
              check.flat === true,
            ];
        checkRef.current = stale ? [false, false, false] : flags;
        if (!check.hand || !check.card) {
          missedChecks++;
          if (missedChecks >= 2) maxSide = 1280;
        } else missedChecks = 0;
        gate.observe(!stale && flags[0] && flags[1] && flags[2] && angleOk(), performance.now());
        setLiveMessage(
          wrong
            ? `This is your ${wrong} hand, but you chose your ${expected} hand.`
            : ring
              ? ringList.length > 0 ? `You have a ring on your ${ringList[0] === "thumb" ? "thumb" : `${ringList[0]} finger`}. Please remove it.` : "You have a ring on. Please remove it."
              : light
              ? light === "dark" ? "Too dark. Turn on a light." : "Too bright. Avoid direct light and glare."
              : bg
              ? bg === "cardMissing" ? "Card not detected. Use a plain, different-color table." : "Change the background to a different color."
              : stale
              ? "Live checks are catching up. Hold still."
              : liveCheckMessage(check),
        );
      } catch (e) {
        if (!alive) return;
        gate.reset();
        checkRef.current = [false, false, false];
        setCardClipPath(null);
        setWrongHand(null);
        setBgIssue(null);
        setLightIssue(null);
        setRingIssue(null);
        const detail = e instanceof Error ? e.message.slice(0, 200) : "";
        setLiveMessage(`Live check unavailable${detail ? `: ${detail}` : ""}. Retrying automatically.`);
      } finally {
        inspecting = false;
      }
    }, 1500);

    const watchdog = setInterval(() => {
      const video = videoRef.current;
      if (!alive || !video || capturingRef.current || document.hidden) return;
      const now = performance.now();
      if (video.readyState >= 2 && video.videoWidth && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        lastFrameAt = now;
      } else if (streamRef.current && now - lastFrameAt > 6000) {
        setCameraKey((k) => k + 1);
      }
    }, 1000);

    return () => {
      alive = false;
      controller?.abort();
      clearInterval(tick);
      clearInterval(inspect);
      clearInterval(watchdog);
      window.removeEventListener("deviceorientation", onOrientation);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      gate.reset();
      preFramesRef.current = [];
    };
  }, [phase, sessionId, cameraKey]);

  const start = async () => {
    const note = await requestOrientation();
    setError(note);
    setCameraKey((k) => k + 1);
    setPhase("camera");
  };

  /* ------------------------------ screens ------------------------------ */

  /* phone-only result page: watch whether the computer takes over */
  useEffect(() => {
    if (phase !== "result" || !sessionId || onDone || test) return;
    let stop = false;
    let baseline: number | null = null;
    const check = () =>
      getSession(sessionId)
        .then((next) => {
          if (stop) return;
          const at = next.activity?.at ?? 0;
          if (baseline == null) {
            baseline = at; // what was already there before this page: never counts
            return;
          }
          const again = retakeFinger(next.activity);
          if (again && at > baseline) {
            // the computer asked for a new photo of this finger: open the camera at once, no QR code
            stop = true;
            baseline = at;
            resetSession(sessionId)
              .then((fresh) => {
                setSession(fresh);
                setSelected(again);
                setPcTook(null);
                setSentToDesktop(false);
                setError(null);
                void start();
              })
              .catch(() => {});
            return;
          }
          const m = next.activity?.phase.match(/^pc:(thumb|index|middle|ring|little)$/);
          if (m && at > baseline) setPcTook(m[1] as FingerKey);
        })
        .catch(() => {});
    check();
    const timer = setInterval(check, 2000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [phase, sessionId, onDone, test]);

  if (phase === "loading") {
    return (
      <div className="oh-phone oh-phone-center">
        <div className="oh-spinner" aria-label="Loading" suppressHydrationWarning />
      </div>
    );
  }

  if (phase === "missing") {
    return (
      <div className="oh-phone oh-phone-center">
        <h1 className="oh-p-title">Session expired</h1>
        <p className="oh-p-sub">This session has expired. Scan the QR code on your computer again to start a new measurement.</p>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="oh-phone oh-phone-center">
        <h1 className="oh-p-title">Let&apos;s try that again</h1>
        <p className="oh-p-sub">{error ?? "The photo could not be measured."}</p>
        <button
          type="button"
          className="oh-p-btn"
          onClick={() => {
            setError(null);
            setCameraKey((k) => k + 1);
            setPhase("camera");
          }}
        >
          Retake photo
        </button>
      </div>
    );
  }

  const stageStyle = { transform: `translateX(-50%) scale(${stage.scale})`, top: stage.top };

  if (phase === "processing") {
    return (
      <div className="oh-phone">
        <div className="ohc-stage" style={stageStyle}>
          <div className="ohp-ring" aria-hidden />
          <h1 className="ohp-title">
            We&rsquo;re calculating
            <br />
            your size
          </h1>
          <p className="ohp-sub">This usually takes about 10 sec</p>
        </div>
      </div>
    );
  }

  if (phase === "result") {
    const view = session ? sizeRows(session) : null;
    if (view && !onDone && !test && (pcTook || sentToDesktop)) {
      const row = view.rows.find((item) => item.finger === (pcTook ?? selected));
      return (
        <div className="oh-phone oh-phone-center oh-handoff">
          <span className="oh-handoff-icon" aria-hidden>
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
              <rect x="6" y="9" width="28" height="18" rx="3" stroke="currentColor" strokeWidth="2" />
              <path d="M14 33h12M20 27v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </span>
          <h1 className="oh-p-title">Your size is ready.<br />Let&apos;s finish on your computer.</h1>
          {row && row.size != null && (
            <p className="oh-handoff-size">
              {row.display}
              <span>{row.label}</span>
            </p>
          )}
          <p className="oh-p-sub">The big screen is where you confirm your fit and lock in your perfect Velia. Your next step is waiting there.</p>
        </div>
      );
    }
    if (!view) {
      return (
        <div className="oh-phone oh-phone-center">
          <h1 className="oh-p-title">We couldn&apos;t find a size</h1>
          <p className="oh-p-sub">Please try again with a clearer photo.</p>
          <button type="button" className="oh-p-btn" onClick={() => setPhase("intro")}>
            Start again
          </button>
        </div>
      );
    }
    if (previous && !(test && thanked)) {
      const row = view.rows.find((item) => item.finger === previous.finger);
      const now = row?.size != null ? row.display : null;
      const same = now != null && now === previous.display;
      return (
        <div className="oh-phone oh-phone-center">
          <h1 className="oh-p-title">Thank you</h1>
          <p className="oh-p-sub">We measured your finger again.</p>
          {previous.hand && previous.hand !== view.hand && (
            <p className="oh-p-sub oh-retake-msg">
              You measured your {previous.hand} hand before. This new photo is your {view.hand} hand.
            </p>
          )}
          <p className="oh-p-sub oh-retake-msg">
            {now == null
              ? "We couldn't size it from the new photo. Your previous size is kept."
              : same
                ? `We found the same size: US ${now}.`
                : `It was US ${previous.display}. With the new photo we found US ${now}.`}
          </p>
          {onDone ? (
            <button
              type="button"
              className="oh-p-btn"
              onClick={() => {
                if (sessionId) publishActivity(sessionId, "done").catch(() => {});
                if (test) setThanked(true);
                else if (session) onDone(session, previous.finger);
              }}
            >
              Continue
            </button>
          ) : (
            <p className="ohr-done">You can go back to your computer.</p>
          )}
        </div>
      );
    }
    return (
      <div className="oh-phone">
        <div className="ohc-stage" style={stageStyle}>
          <h1 className="ohr-title">Your first estimates</h1>
          <p className="oh-hand-tag ohr-tag">{view.hand === "left" ? "Left" : "Right"} hand</p>
          <div className="ohr-hand">
            <HandPhoto hand={view.hand} finger={selected} />
          </div>
          <div className="ohr-cards" role="radiogroup" aria-label="Finger">
            {view.rows.map((row) => {
              const on = row.finger === selected;
              return (
                <button
                  key={row.finger}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`ohr-card ${on ? "on" : ""} ${row.size == null ? "nosize" : ""}`}
                  onClick={() => setSelected(row.finger)}
                >
                  <span className="ohr-size">{row.display}</span>
                  <span className="ohr-finger">{row.label}</span>
                  <span className={`ohr-note ${row.outOfRange ? "warn" : ""}`}>
                    {row.between
                      ? ""
                      : row.size == null
                        ? row.outOfRange ? "Outside our sizes." : "Not measured."
                        : "Should feel comfortable."}
                  </span>
                  {row.bestFit && !row.between && <em className="oh-best">Best fit</em>}
                  <span className={`velia-radio ohr-radio ${on ? "on" : ""}`} aria-hidden />
                </button>
              );
            })}
          </div>
          {test ? null : onDone ? (
            <button
              type="button"
              className="ohr-btn"
              disabled={selected == null}
              onClick={() => {
                if (!selected) return;
                if (sessionId) publishDone(sessionId, selected).catch(() => {});
                if (session) onDone(session, selected);
              }}
            >
              Continue
            </button>
          ) : sentToDesktop ? (
            <p className="ohr-done">Look at your computer to continue.</p>
          ) : (
            <button
              type="button"
              className="ohr-btn"
              disabled={selected == null}
              onClick={() => {
                if (!selected) return;
                setSentToDesktop(true);
                if (sessionId) publishDone(sessionId, selected).catch(() => {});
              }}
            >
              Continue on desktop
            </button>
          )}
        </div>
      </div>
    );
  }


  if (phase === "camera") {
    const looksGood = count !== null || taking;
    const levelOk = bubble ? bubble.angle <= 3 : !needsMotion;
    const items = ["Place your hand below the card", "Spread your fingers", "Lay your phone flat"];
    return (
      <div className="oh-phone oh-cam">
        <video ref={videoRef} className="oh-video" playsInline muted autoPlay />
        <div className="oh-shade" aria-hidden />
        {wrongHand && (
          <div className="ohc-wrong" role="alert">
            <b>That&apos;s your {wrongHand} hand</b>
            <span>
              You chose your {expectedHandRef.current ?? (wrongHand === "left" ? "right" : "left")} hand. Show that hand to the camera, or go back and choose again.
            </span>
          </div>
        )}
        {ringDebug && <div className="ohc-ringdebug">{ringDebug}</div>}
        {!wrongHand && ringIssue && (
          <div className="ohc-wrong bg ring" role="alert">
            <b>You have a ring on</b>
            <span>
              {ringIssue.length > 0
                ? `Please remove the ring on your ${ringIssue.map((f) => (f === "thumb" ? "thumb" : `${f} finger`)).join(" and ")}, then show your hand again.`
                : "Please remove your ring, then show your hand again."}
            </span>
          </div>
        )}
        {!wrongHand && !ringIssue && lightIssue && (
          <div className="ohc-wrong bg" role="alert">
            <b>{lightIssue === "dark" ? "Not enough light" : "Too much light"}</b>
            <span>
              {lightIssue === "dark"
                ? "Turn on a light."
                : "Avoid direct light and glare."}
            </span>
          </div>
        )}
        {!wrongHand && !ringIssue && !lightIssue && !bgIssue && otherHand && previous?.hand && (
          <div className="ohc-wrong bg" role="status">
            <b>That&apos;s your {otherHand} hand</b>
            <span>You measured your {previous.hand} hand before.</span>
          </div>
        )}
        {!wrongHand && !ringIssue && !lightIssue && bgIssue && (
          <div className="ohc-wrong bg" role="alert">
            <b>{bgIssue === "cardMissing" ? "Card not detected" : "Change the background"}</b>
            <span>
              {bgIssue === "cardMissing"
                ? "Use a plain table in a different color from your card."
                : bgIssue === "card"
                ? "The table looks like your card. Use a different color."
                : "The table is too similar. Use a different color."}
            </span>
          </div>
        )}
        {/* Privacy: the card area is blurred on screen only. The measurement reads the camera video directly, so the photos are not affected. */}
        {LIVE_CARD_BLUR && cardClipPath ? (
          <div className="ohc-card-blur" style={{ clipPath: `polygon(${cardClipPath})`, WebkitClipPath: `polygon(${cardClipPath})` }} aria-hidden />
        ) : (
          <div className="ohc-privacy" style={{ height: stage.top + 253 * stage.scale }} aria-hidden />
        )}
        <div className="ohc-stage" style={stageStyle}>
          <div className="ohc-zone" style={{ top: 71, height: 180 }} aria-hidden>
            <span>Card</span>
            <em className="ohc-priv-note">
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                <path d="M3 5V3.8a3 3 0 0 1 6 0V5M2.5 5h7v5.5h-7z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
              </svg>
              Card hidden for your privacy
            </em>
          </div>
          <div className="ohc-zone" style={{ top: 255, height: 313 }} aria-hidden>
            <span>Hand</span>
            {!looksGood && (
              <>
                <i className={`ohc-target ${levelOk ? "ok" : ""}`} />
                <i className="ohc-target-ring" />
                <i
                  className={`ohc-target-dot ${levelOk ? "ok" : ""}`}
                  style={{ transform: `translate(${bubble?.x ?? 0}px, ${bubble?.y ?? 0}px)` }}
                />
                {bubble && <div className="ohc-angle">{bubble.angle.toFixed(1)}° · max 3°{checkMs != null ? ` · check ${checkMs}s` : ""}</div>}
                {needsMotion && (
                  <button
                    type="button"
                    className="ohc-motion"
                    onClick={async () => {
                      const note = await requestOrientation();
                      if (note) setError(note);
                    }}
                  >
                    Enable motion sensor
                  </button>
                )}
              </>
            )}
          </div>
          {count !== null && (
            <div className="ohc-count" aria-live="assertive">
              {count}
            </div>
          )}
          {!looksGood && (
            <div className="ohc-hint" role="status">
              {liveMessage}
            </div>
          )}
          {looksGood ? (
            <div className="ohc-good">
              <RingDone size={20} />
              <p>Looks good! Stay still!</p>
            </div>
          ) : (
            items.map((text, i) => (
              <div key={text} className={`ohc-row ${checks[i] ? "on" : ""}`} style={{ top: 572 + i * 52 }}>
                <span className="ohc-icon">{checks[i] ? <RingDone size={20} /> : <RingPending />}</span>
                {text}
              </div>
            ))
          )}
          <PhotoSlot src={PHONE_THUMB_SRC} className="ohc-thumb">
            <HandIllustration card />
          </PhotoSlot>
        </div>
        {cameraError && (
          <div className="oh-cam-error" role="alert">
            <p>{cameraError}</p>
            <button type="button" className="oh-p-btn" onClick={() => setCameraKey((k) => k + 1)}>
              Restart camera
            </button>
          </div>
        )}
        {error && <div className="oh-cam-note" role="alert">{error}</div>}
        <button
          type="button"
          className="oh-cam-close"
          aria-label="Back"
          onClick={() => {
            setError(null);
            setPhase("intro");
          }}
        >
          ×
        </button>
      </div>
    );
  }

  /* intro */
  return (
    <div className="oh-phone oh-intro">
      <div className="ohc-stage" style={stageStyle}>
        <div className="ohi-art">
          <img className="ohi-gif" src="/velia/guide/mobile-photo.gif?v=1" alt="Lay your hand flat with a card above it, then take the photo from above with your phone." />
        </div>
        <h1 className="ohi-title">Take a photo of your hand with a standard-size card</h1>
        <button type="button" className="ohi-examples" onClick={() => setExamples(true)}>
          More information
        </button>
        <div className="ohi-note">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2171ff" strokeWidth="1.5" aria-hidden>
            <circle cx="12" cy="12" r="9.25" />
            <path d="M12 11v5.5" strokeLinecap="round" />
            <circle cx="12" cy="7.8" r=".6" fill="#2171ff" />
          </svg>
          <p>Nothing is scanned. We don&apos;t read or store any card data.</p>
        </div>
        <button type="button" className="ohi-start" onClick={start}>
          Start
        </button>
        {error && <p className="ohi-error">{error}</p>}
      </div>
      {examples && (
        <div className="ohi-sheet-scrim" role="presentation" onClick={() => setExamples(false)}>
          <div className="ohi-sheet" role="dialog" aria-modal="true" aria-label="Examples" onClick={(e) => e.stopPropagation()}>
            <h2>More information</h2>
            <div className="oh-tips">
              {TIPS.map(([heading, copy]) => (
                <div key={heading}>
                  <b>{heading}</b>
                  <span>{copy}</span>
                </div>
              ))}
            </div>
            <button type="button" className="oh-p-btn" onClick={() => setExamples(false)}>
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Phone side of the flow. Opened from the QR code (/m) or, on a phone, straight from the website. */
export function PhoneFlow(props: PhoneFlowProps) {
  return (
    <>
      <PhoneFlowInner {...props} />
      {props.onExit && (
        <button type="button" className="ohp-exit" aria-label="Back to the website" onClick={props.onExit}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M19 12H5" />
            <path d="M11 6l-6 6 6 6" />
          </svg>
        </button>
      )}
    </>
  );
}
