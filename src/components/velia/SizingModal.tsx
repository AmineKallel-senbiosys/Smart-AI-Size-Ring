"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fingerPhrase, nextFingerAdvice } from "@/components/explore/FingerPlanStep";
import { decideReadings, readingFromCirc, type FlowReading, type MethodId } from "@/components/explore/sizing-decision";
import { Pill, VeliaModalShell } from "@/components/velia/VeliaModalShell";
import { CalibrationGuide, type CalGuideKind } from "@/components/velia/CalibrationGuide";
import "@/components/velia/calibration-guide.css";
import "@/components/velia/method-table.css";
import "@/components/velia/mobile-modal.css";
import { PAIR_SESSION_KEY, SIZING_STATE_KEY, clearSizingResume, modeKey, readJson, writeJson } from "@/lib/onehand/resume";
import { isMobileViewport, useIsMobile } from "@/lib/onehand/device";
import { GenderStep } from "@/components/onehand/GenderStep";
import { OneHandPair } from "@/components/onehand/OneHandPair";
import { COMFORT_LINE, hubHeadline, ruleMessage } from "@/lib/onehand/result-rules";
import { OneHandSizes } from "@/components/onehand/OneHandSizes";
import { createLink, getLink, linkUrl, putLink, type LinkMethod } from "@/lib/onehand/link";
import { doneFinger, endAllSessions, getSession, publishActivity, publishRetake, sizeRows, type FingerKey, type Gender, type HandSide, type OneHandSession } from "@/lib/onehand/engine";
import {
  CARD_HEIGHT_MM,
  CARD_WIDTH_MM,
  DEFAULT_CARD_HEIGHT_CSS_PX,
  loadCalibration,
  mmPerPxFromOutline,
  saveCalibration,
  type StoredCalibration,
} from "@/lib/calibration";
import { diameterToCircumference, formatMm } from "@/lib/convert";
import { SYSTEM_NAME, SYSTEM_SIZES, type RingSystem } from "@/lib/ring-systems";
import {
  COMPETITOR_US_SIZES,
  fitBandFor,
  stockedFromCompetitorUs,
  stockedFromIndianUs,
  type AvailableUsSize,
  type FingerPick,
} from "@/lib/explore-flow";

type Screen = "gender" | "pair" | "sizes" | "hub" | "known" | "kitSizer" | "cal" | "ring" | "strip" | "result" | "kit" | "share" | "linkdone";
type CameraSize = { finger: FingerKey; hand: HandSide; gender: Gender | null; size: number; also?: number | null; display: string; at: number };
type Outcome =
  | { kind: "size"; us: AvailableUsSize; camera?: CameraSize | null }
  | { kind: "kit"; camera?: CameraSize | null };
const CAMERA_STORE_KEY = "velia.sizing.camera";
const cameraKey = (test: boolean) => modeKey(CAMERA_STORE_KEY, test);


const METHODS: { id: MethodId; title: string; sub: string; label: string }[] = [
  { id: "known", title: "I know my size", sub: "From a jeweler or a ring sizer", label: "Known size" },
  { id: "kit", title: "Another ring sizing kit", sub: "Another smart ring brand or a sizer set", label: "Sizing kit" },
  { id: "ring", title: "A ring I own", sub: "Match a circle on screen", label: "Ring" },
  { id: "strip", title: "Paper strip", sub: "Wrap, mark, measure on screen", label: "Paper strip" },
];

const KIT_TABS: { id: KitBrand; label: string }[] = [
  { id: "oura", label: "Oura" },
  { id: "ringconn", label: "RingConn" },
  { id: "ultrahuman", label: "UltraHuman" },
];

const PICK_CARDS: { id: MethodId; title: string; sub: string }[] = [
  { id: "known", title: "Convert my ring size", sub: "From a jeweler or another ring sizing kit" },
  { id: "kit", title: "Ring sizing kit", sub: "Another smart ring brand" },
  { id: "ring", title: "Measure a ring I own", sub: "Match a circle on screen" },
  { id: "strip", title: "Measure my finger with paper", sub: "Wrap a strip, mark it,\nmeasure on screen" },
];

/** Text of the (i) pop-up on the result screen (from https://veliaring.com/pages/why-velia, in short). */
/** the fit bar runs from US 6 to US 12 in millimetres (same limits for men and women) */
const SCALE_TICKS = [
  { label: "US 6", mm: 52.64 },
  { label: "US 8", mm: 57.62 },
  { label: "US 10", mm: 63.86 },
  { label: "US 12", mm: 69.23 },
] as const;
const SCALE_PAD = 6;
/** the fit bar on the result screen is switched off for now: set to true to bring it back */
const SHOW_FIT_BAR = false;
/** inner circumference of each size of the sizing kit, in millimetres */
const KIT_MM: Record<number, number> = { 5: 49.5, 6: 52, 7: 54.7, 8: 57.2, 9: 59.7, 10: 62.3, 11: 64.9, 12: 67.7, 13: 70.1, 14: 71.2 };

/** the jeweler's circumference above US 12 (69.23 mm) is bigger than any size we make */
const KNOWN_MAX_MM = 69.23;
function measuredReading(id: MethodId, mm: number): FlowReading {
  return mm > KNOWN_MAX_MM ? { id, circMm: mm, us: null, color: "black", tooLarge: true } : readingFromCirc(id, mm);
}
/** The size as the jeweler's system wrote it ("US 8.5", "UK N½", "EU 54", "57.0 mm"): the messages quote this one. */
/** EU (ISO 8653) size = inner circumference in mm: "EU 57", or "EU 57.5" between whole sizes. */
function euText(mm: number): string {
  const r = Math.round(mm * 10) / 10;
  return `EU ${Number.isInteger(r) ? r : r.toFixed(1)}`;
}
function labelFor(id: string, reading: FlowReading): string | undefined {
  if (id !== "known" || !reading.enteredSys) return undefined;
  if (reading.enteredSys === "mm") return reading.circMm != null ? euText(reading.circMm) : undefined;
  return reading.enteredPick ? `${SYSTEM_NAME[reading.enteredSys]} ${reading.enteredPick}` : undefined;
}

/** The US size to quote in a message: what the customer entered (kit US 5, jeweler US 8.5), not the chart size it was rounded to. UK / EU / mm entries are quoted as the nearest half US size. */
function shownFor(id: string, us: number | null, reading: FlowReading): number | undefined {
  if (us == null) return undefined;
  if (id === "kit") return reading.enteredUs != null && reading.enteredUs !== us ? reading.enteredUs : undefined;
  if (id === "known") {
    let entered: number | null = null;
    if (reading.enteredSys === "us" && reading.enteredPick) entered = Number(reading.enteredPick);
    else if (reading.circMm != null) entered = Math.round(((reading.circMm - 36.53) / 2.5535) * 2) / 2;
    return entered != null && Number.isFinite(entered) && entered !== us ? entered : undefined;
  }
  return undefined;
}

/** What the customer typed or picked for a method, shown in the size column when it has no Velia size. */
function enteredText(id: string, reading: FlowReading | undefined): string | null {
  if (!reading) return null;
  if (id === "known") {
    if (reading.enteredSys && reading.enteredSys !== "mm" && reading.enteredPick) return reading.enteredSys === "us" ? reading.enteredPick : `${SYSTEM_NAME[reading.enteredSys]} ${reading.enteredPick}`;
    return reading.circMm != null ? euText(reading.circMm) : null;
  }
  if (id === "kit" && reading.enteredUs != null) return String(reading.enteredUs);
  return null;
}

function knownReading(mm: number): FlowReading {
  return measuredReading("known", mm);
}

const WHY_VELIA_URL = "https://veliaring.com/pages/why-velia";
const WHY_VELIA: [string, string][] = [
  ["Miniature PPG module", "Velia builds its own light sensor module, so advanced sensing fits in a very slim ring."],
  ["108 optical paths", "Six photodetectors and 18 LEDs create 108 light paths, to capture precise data day and night."],
  ["360° constellation", "Sensors all around the ring keep the tracking accurate, even when the ring turns on your finger."],
];

const PICK_ART = { known: "/velia/pick-known.png", kit: "/velia/pick-kit.png?v=2", ring: "/velia/pick-ring2.png", strip: "/velia/pick-strip2.png" } as const;

type KitBrand = NonNullable<FlowReading["kitBrand"]>;

type RowId = "known" | "kit" | "camera" | "cameraLo" | "ring" | "strip";
/** Fixed order of the result table. "sure" = we trust it, the others can be a mistake. */
const TABLE_ROWS: { id: RowId; title: string; sub: string; sure: boolean }[] = [
  { id: "known", title: "Jeweler size", sub: "Size given by a jeweler", sure: true },
  { id: "kit", title: "Another sizing kit", sub: "Another smart ring brand or sizer set", sure: true },
  { id: "camera", title: "Camera", sub: "Your photo", sure: false },
  { id: "ring", title: "A ring I own", sub: "Matched on screen", sure: false },
  { id: "strip", title: "Paper strip", sub: "Wrapped and measured on screen", sure: false },
];

const FIT_LABEL: Record<FlowReading["color"], string> = {
  green: "Ok",
  red: "Loose",
  black: "Tight",
};

const FIT_CLASS: Record<FlowReading["color"], string> = {
  green: "tag",
  red: "tag warn",
  black: "tag ink",
};

function readingChip(reading: FlowReading): { label: string; className: string } {
  const size =
    reading.tooLarge && reading.enteredUs != null
      ? `US${reading.enteredUs}`
      : reading.us != null
        ? `US${reading.us}`
        : null;
  const fit = FIT_LABEL[reading.color];
  return {
    label: size ? `${size} ${fit}` : fit,
    className: FIT_CLASS[reading.color],
  };
}

const STRIP_STEPS = [
  ["Cut a thin strip", "About 5 mm wide."],
  ["Wrap your finger", "Snug, but not tight."],
  ["Mark the overlap", "Draw one line across both ends, so the strip gets two lines."],
  ["Measure it on screen", "First line on 0, then move the blue line to the second line."],
];

const STRIP_MIN_MM = 40;
const STRIP_MAX_MM = 80;
const RING_MIN_MM = 13;
const RING_MAX_MM = 25;
const RULER_SPAN_PX = 641;
const RULER_X0 = 8;
const RULER_BASE = 100;
const RULER_H = 134;

function stepFor(screen: Screen, paired: boolean): 1 | 2 | 3 {
  if (screen === "gender") return 1;
  if (screen === "pair") return paired ? 2 : 1;
  if (screen === "result" || screen === "kit" || screen === "linkdone") return 3;
  return 2;
}

function SliderFoot({
  label,
  min,
  max,
  step,
  value,
  onChange,
  onBack,
  onContinue,
  ariaLabel,
  nudge,
}: {
  label?: string;
  /** size of one tap on − / + (default: 5 steps) */
  nudge?: number;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  onBack: () => void;
  onContinue: () => void;
  ariaLabel: string;
}) {
  const jump = nudge ?? step * 5;
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const valueRef = useRef(value);
  valueRef.current = value;
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  // tap = one step, hold = keeps going
  const hold = (dir: 1 | -1) => {
    const go = () => {
      const next = clamp(valueRef.current + dir * jump);
      valueRef.current = next;
      onChange(next);
    };
    go();
    stop();
    timer.current = setInterval(go, 90);
  };
  const stepBtn = (dir: 1 | -1) => (
    <button
      type="button"
      className="velia-step-btn"
      aria-label={dir === 1 ? `Bigger: ${ariaLabel}` : `Smaller: ${ariaLabel}`}
      onPointerDown={(event) => {
        event.preventDefault();
        hold(dir);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onChange(clamp(value + dir * jump));
        }
      }}
      disabled={dir === 1 ? value >= max : value <= min}
    >
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <path d={dir === 1 ? "M7 1.5v11M1.5 7h11" : "M1.5 7h11"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </button>
  );
  return (
    <div className="velia-f-row">
      <Pill tone="light" back onClick={onBack}>Back</Pill>
      <div className="velia-f-mid">
        {label != null ? <div className="velia-f-label">{label}</div> : null}
        {stepBtn(-1)}
        <input
          type="range"
          className="velia-range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(+event.target.value)}
          aria-label={ariaLabel}
        />
        {stepBtn(1)}
      </div>
      <Pill onClick={onContinue}>Continue</Pill>
    </div>
  );
}

function StripRuler({
  mmPerPx,
  lengthMm,
  onLengthChange,
}: {
  mmPerPx: number;
  lengthMm: number;
  onLengthChange: (mm: number) => void;
}) {
  // Stored calibration is mm per CSS px; prototype ruler math uses px per mm.
  const pxPerMm = mmPerPx > 0 ? 1 / mmPerPx : 0;
  // the ruler is drawn 1:1 in screen pixels and is as wide as its box (never scaled: it must stay true to size)
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxW, setBoxW] = useState(RULER_SPAN_PX + 15);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const read = () => setBoxW(Math.max(200, Math.floor(el.clientWidth)));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const last = pxPerMm > 0 ? Math.floor((boxW - RULER_X0 - 8) / pxPerMm) : 0;
  const ticks: ReactNode[] = [];
  for (let mm = 0; mm <= last; mm += 1) {
    const x = RULER_X0 + mm * pxPerMm + 0.5;
    const h = mm % 5 === 0 ? 32 : 20;
    ticks.push(
      <line key={`t-${mm}`} x1={x} y1={RULER_BASE - h} x2={x} y2={RULER_BASE} stroke="#808080" strokeWidth={1} />,
    );
    if (mm % 10 === 0) {
      ticks.push(
        <text
          key={`l-${mm}`}
          x={x}
          y={RULER_BASE + 29}
          fontSize={16}
          fontWeight={500}
          textAnchor="middle"
          fill="#000"
        >
          {mm}
        </text>,
      );
    }
  }
  const mx = RULER_X0 + lengthMm * pxPerMm;

  const setFromClientX = (clientX: number, svg: SVGSVGElement) => {
    const rect = svg.getBoundingClientRect();
    const mm = ((clientX - rect.left) * boxW / rect.width - RULER_X0) / pxPerMm;
    const next = Math.min(STRIP_MAX_MM, Math.max(STRIP_MIN_MM, Math.round(mm * 2) / 2));
    onLengthChange(next);
  };

  return (
    <div
      className="velia-ruler"
      ref={boxRef}
      aria-label="Millimetre ruler"
      onPointerDown={(event) => {
        const svg = event.currentTarget.querySelector("svg");
        if (!svg) return;
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        setFromClientX(event.clientX, svg);
      }}
      onPointerMove={(event) => {
        if (event.buttons !== 1) return;
        const svg = event.currentTarget.querySelector("svg");
        if (!svg) return;
        setFromClientX(event.clientX, svg);
      }}
    >
      <svg width={boxW} height={RULER_H} viewBox={`0 0 ${boxW} ${RULER_H}`} aria-hidden>
        {ticks}
        <line x1={mx} y1={0} x2={mx} y2={RULER_BASE} stroke="#2171ff" strokeWidth={3} />
        <rect className="grab" x={mx - 12} y={0} width={24} height={RULER_BASE} fill="transparent" />
      </svg>
    </div>
  );
}

type Props = {
  onClose: () => void;
  onComplete: (outcome: Outcome) => void;
  /** /test: the flow ends on the Recommended size page (no confirmation methods) */
  test?: boolean;
  /** opened from a short link on a computer: only this method (ring / paper strip), the result goes back to the phone */
  link?: { code: string; method: LinkMethod; finger: string };
};

export function SizingModal({ onClose, onComplete, test = false, link }: Props) {
  const [screen, setScreen] = useState<Screen>(link ? "cal" : "gender");
  const [gender, setGender] = useState<Gender | null>(null);
  // "auto": the photo tells which hand it is; a real side is only set to ask for the other hand
  const [oneHand, setOneHand] = useState<HandSide | "auto">("auto");
  const [checkedHands, setCheckedHands] = useState<HandSide[]>([]);
  const [paired, setPaired] = useState(false);
  const [ohSession, setOhSession] = useState<OneHandSession | null>(null);
  const [ohFinger, setOhFinger] = useState<FingerKey>("index");
  // on "Your first estimates" no finger is selected until the customer picks one
  const [ohPicked, setOhPicked] = useState(false);
  const [aiSize, setAiSize] = useState<number | null>(null);
  // second size when the finger sits between two sizes (e.g. 10 or 12)
  const [aiAlso, setAiAlso] = useState<number | null>(null);
  const [retakeOpen, setRetakeOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  // info bubble of the result table: shown on hover, or kept open after a click until the next click elsewhere
  // the (i) next to the size: the comfort line ("Velia is designed to be worn comfortably...") is read there, not under the message
  const [cmfOpen, setCmfOpen] = useState(false);
  useEffect(() => {
    if (!cmfOpen) return;
    const close = () => setCmfOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [cmfOpen]);
  // chip tooltip ("Precise methods / Digital estimates"): drawn in a portal above everything, so the list can never clip it
  const [mtip, setMtip] = useState<{ cx: number; top: number; bottom: number; pinned: boolean } | null>(null);
  useEffect(() => {
    if (!mtip) return;
    const close = () => setMtip(null);
    const onDown = (event: PointerEvent) => {
      if (!(event.target as HTMLElement | null)?.closest?.(".vt3-chip, .vt3-mtip")) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [mtip]);
  const showMtip = (el: HTMLElement, pinned: boolean) => {
    const r = el.getBoundingClientRect();
    setMtip({ cx: r.left + r.width / 2, top: r.top, bottom: r.bottom, pinned });
  };
  const [retakeNote, setRetakeNote] = useState<string | null>(null);
  const [comfortFingers, setComfortFingers] = useState<string[]>([]);
  const [pickCard, setPickCard] = useState<MethodId>("known");
  const [pickTouched, setPickTouched] = useState(false);
  const [cameraSize, setCameraSize] = useState<CameraSize | null>(null);
  const [cameraMatched, setCameraMatched] = useState(false);
  const [picks, setPicks] = useState<FingerPick[]>([]);
  const [idx, setIdx] = useState(0);
  const [readings, setReadings] = useState<FlowReading[]>([]);
  const [result, setResult] = useState<{ us: AvailableUsSize; okCount: number } | null>(null);
  const [pending, setPending] = useState<MethodId | null>(link?.method ?? null);
  const [calibration, setCalibration] = useState<StoredCalibration | null>(null);
  const [knownMm, setKnownMm] = useState(57);
  // the jeweler's size system: mm (circumference), US, UK or EU; knownPick = the chip chosen in US / UK / EU
  const [knownSys, setKnownSys] = useState<RingSystem>("mm");
  const [knownPick, setKnownPick] = useState<string | null>(null);
  const [kitUs, setKitUs] = useState<number | null>(null);
  // "All Other sizing Kits" or "UltraHuman": same sizes and the same rules for now
  // kitBrand = the sizer the chosen size belongs to; kitTab = the tab being looked at (only one size is chosen across both)
  const [kitBrand, setKitBrand] = useState<KitBrand>("oura");
  const [kitTab, setKitTab] = useState<KitBrand>("oura");
  const [diameterMm, setDiameterMm] = useState(18.14);
  const [calScale, setCalScale] = useState(1);
  // the card must fit the free space of a small screen (e.g. a 13" laptop): the slider stops at what fits
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const [maxCalScale, setMaxCalScale] = useState(2.5);
  const cardHeightPx = DEFAULT_CARD_HEIGHT_CSS_PX * calScale;
  const cardWidthPx = cardHeightPx * (CARD_WIDTH_MM / CARD_HEIGHT_MM);
  const [stripMm, setStripMm] = useState(57);
  const [stripGuide, setStripGuide] = useState(link?.method === "strip");
  // "what you will do" pop-ups for the card and ring screens: shown once per visit, reopened with the "How does this work?" link
  const [seenGuide, setSeenGuide] = useState<Record<CalGuideKind, boolean>>({ card: false, ring: false, strip: false });
  const [reopenGuide, setReopenGuide] = useState<CalGuideKind | null>(null);
  // phone: the link that hands ring / paper strip over to a computer
  const [shareMethod, setShareMethod] = useState<LinkMethod | null>(null);
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [shareOpened, setShareOpened] = useState(false);
  const [shareErr, setShareErr] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [picked, setPicked] = useState<RowId | null>(null);
  const [resume, setResume] = useState(false);
  // phone: coming back from the methods page re-opens the phone sizes page (same measurement)
  const [reopen, setReopen] = useState(false);
  const [pairKey, setPairKey] = useState(0);
  const mobile = useIsMobile();
  // ring and paper strip need a big screen: on a phone they open a link to continue on a computer (nothing is blocked)
  const blocked = (_id: MethodId) => false;
  /** where a method screen returns to: the methods page, or the result table when it was opened with Edit */
  const [origin, setOrigin] = useState<"hub" | "result">("hub");

  // After a reload (F5 or dev hot reload) come back to the same step with the same QR session.
  // On a phone a reload always starts a brand-new session from the first step (nothing is restored).
  useLayoutEffect(() => {
    if (link) return;
    if (isMobileViewport()) {
      clearSizingResume(test);
      try {
        window.localStorage.removeItem(cameraKey(test));
      } catch {
        /* ignore */
      }
      return;
    }
    const saved = readJson<{ screen: Screen; gender: Gender | null; oneHand: HandSide | "auto" }>(modeKey(SIZING_STATE_KEY, test));
    if (!saved || !saved.gender) return;
    setGender(saved.gender);
    setOneHand(saved.oneHand ?? "auto");
    if (saved.screen === "pair") {
      setResume(true);
      setScreen("pair");
    }
  }, []);

  useEffect(() => {
    if (!isMobileViewport() && gender && (screen === "gender" || screen === "pair" || screen === "sizes")) {
      writeJson(modeKey(SIZING_STATE_KEY, test), { screen: screen === "sizes" ? "pair" : screen, gender, oneHand });
    }
  }, [screen, gender, oneHand]);

  useEffect(() => {
    const stored = loadCalibration();
    setCalibration(stored);
    if (stored?.scale) setCalScale(stored.scale);
    // opened from the phone's link on a screen that was calibrated before: no need to calibrate again
    if (link && stored) setScreen(link.method === "strip" ? "strip" : "ring");
  }, []);

  useEffect(() => {
    if (screen !== "cal") return;
    const fit = () => {
      const zone = zoneRef.current;
      const modal = zone?.closest(".velia-modal") as HTMLElement | null;
      if (!zone || !modal) return;
      // room left on this screen: the window height minus everything on the page that is not the card
      const overhead = modal.offsetHeight - zone.offsetHeight;
      const byHeight = (window.innerHeight - 24 - overhead) / DEFAULT_CARD_HEIGHT_CSS_PX;
      const byWidth = (window.innerWidth - 24 - 96) / (DEFAULT_CARD_HEIGHT_CSS_PX * (CARD_WIDTH_MM / CARD_HEIGHT_MM));
      const cap = Math.min(3.8, Math.max(0.8, Math.min(byHeight, byWidth)));
      setMaxCalScale(cap);
      setCalScale((current) => Math.min(current, cap));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [screen]);

  // The window grows to the real size of what must be shown to scale (card, ruler), so every screen can calibrate.
  useLayoutEffect(() => {
    const modal = zoneRef.current?.closest(".velia-modal") as HTMLElement | null ?? (document.querySelector(".velia-modal") as HTMLElement | null);
    if (!modal) return;
    let w = 0;
    let h = 0;
    if (screen === "cal") {
      w = cardWidthPx;
      h = cardHeightPx;
    } else if (screen === "strip" && calibration) {
      w = RULER_X0 + STRIP_MAX_MM / calibration.mmPerPx + 16;
    }
    modal.style.setProperty("--need-w", `${Math.round(w)}px`);
    modal.style.setProperty("--need-h", `${Math.round(h)}px`);
    return () => {
      modal.style.removeProperty("--need-w");
      modal.style.removeProperty("--need-h");
    };
  }, [screen, cardWidthPx, cardHeightPx, calibration]);

  useEffect(() => {
    if (screen === "cal") setCalScale(calibration?.scale ?? 1);
  }, [screen, calibration?.scale]);

  useEffect(() => {
    // Escape only closes the small paper-strip guide; it never leaves the sizing flow.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && stripGuide) setStripGuide(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stripGuide]);

  const current = picks[idx];
  const fingerLabel = link?.finger || (current ? fingerPhrase(current.hand, current.finger) : "finger");
  // leaving the card / ring screens re-arms their pop-up, so it shows every time the user comes back (also from "Measure my strip")
  useEffect(() => {
    if (screen !== "cal" && screen !== "ring" && screen !== "strip") setSeenGuide({ card: false, ring: false, strip: false });
  }, [screen]);
  const calGuide: CalGuideKind | null = stripGuide
    ? null
    : reopenGuide ?? (screen === "cal" && !seenGuide.card ? "card" : screen === "ring" && !seenGuide.ring ? "ring" : screen === "strip" && !seenGuide.strip ? "strip" : null);
  const closeCalGuide = () => {
    if (!calGuide) return;
    setSeenGuide((seen) => ({ ...seen, [calGuide]: true }));
    setReopenGuide(null);
  };
  const nextAdvice = nextFingerAdvice(picks, idx);
  const hubDecision = decideReadings(readings);
  // the methods page always uses the card design, with or without a size from the photo
  const pickMode = true;
  // A measurement that lands on the same US size as the photo confirms it, whatever the fit label says.
  const confirmed = aiSize != null && readings.some((r) => r.us != null && (Number(r.us) === aiSize || Number(r.us) === aiAlso) && !r.belowChart);
  const aiText = aiSize == null ? "" : aiAlso != null ? `${Math.min(aiSize, aiAlso)} or ${Math.max(aiSize, aiAlso)}` : String(aiSize);
  // The methods page speaks with the same decision engine as the result screen, so both always say the same thing.
  const hubCam = aiSize != null ? { lo: aiAlso != null ? Math.min(aiSize, aiAlso) : aiSize, hi: aiAlso != null ? Math.max(aiSize, aiAlso) : aiSize, two: aiAlso != null } : null;
  const moreLeft = PICK_CARDS.some((card) => !readings.some((r) => r.id === card.id));
  const hubText = hubHeadline({
    more: moreLeft,
    camera: hubCam ? { lo: hubCam.lo, hi: hubCam.hi } : null,
    others: (["known", "kit", "ring", "strip"] as const).flatMap((id) => {
      const reading = readings.find((item) => item.id === id);
      if (!reading) return [];
      const us = reading.us != null && !reading.belowChart && !reading.tooLarge ? Number(reading.us) : null;
      const between = us != null && hubCam?.two === true && us === hubCam.hi && reading.enteredUs != null && reading.enteredUs % 2 === 1 && reading.enteredUs === us - 1 ? reading.enteredUs : undefined;
      return [{ id, us, between, shown: shownFor(id, us, reading), label: labelFor(id, reading), entered: us == null ? reading.enteredUs ?? undefined : undefined, dir: us == null && !reading.noMatch ? (reading.tooLarge ? ("above" as const) : reading.belowChart ? ("below" as const) : undefined) : undefined, noMatch: us == null && reading.noMatch ? true : undefined }];
    }),
  });
  const finishConfirmed = () => {
    if (aiSize == null) return;
    setCameraMatched(true);
    setResult({ us: aiSize as AvailableUsSize, okCount: readings.length + 1 });
    setMsg(null);
    setScreen("result");
  };
  const methodUsed = (card: MethodId) => readings.some((r) => r.id === card);
  const activeCard: MethodId = methodUsed(pickCard) || blocked(pickCard) ? (PICK_CARDS.find((c) => !methodUsed(c.id) && !blocked(c.id))?.id ?? pickCard) : pickCard;
  const openPick = (card: MethodId) => {
    openMethod(card);
  };

  const resetFinger = (fingerIndex: number) => {
    setIdx(fingerIndex);
    setReadings([]);
    setCameraMatched(false);
    setResult(null);
    setPending(null);
    setKnownMm(57);
    setKitUs(null);
    setKitBrand("other");
    setKitTab("other");
    setDiameterMm(18.14);
    setStripMm(57);
    setMsg(null);
    setScreen("hub");
  };

  const openMethod = (id: MethodId, from: "hub" | "result" = "hub", local = false) => {
    setOrigin(from);
    if (mobile && !local && (id === "ring" || id === "strip")) {
      // a phone is too small to measure a ring or a strip: give a link to continue on a computer
      setShareMethod(id);
      setShareCode(null);
      setShareOpened(false);
      setShareErr(null);
      setShareNote(null);
      setScreen("share");
      createLink(id, fingerLabel)
        .then((made) => setShareCode(made.code))
        .catch((e: Error) => setShareErr(e.message));
      return;
    }
    // Opening a method again edits it: its saved value is put back on screen.
    const prior = readings.find((reading) => reading.id === id);
    if (id === "known" && prior?.circMm != null) setKnownMm(Math.min(80, Math.max(40, +prior.circMm.toFixed(1))));
    if (id === "known") {
      // reopen on the system and the size the customer chose
      setKnownSys(prior?.enteredSys && prior.enteredSys !== "eu" ? prior.enteredSys : "mm");
      setKnownPick(prior?.enteredPick ?? null);
    }
    if (id === "kit") {
      setKitUs(prior?.enteredUs ?? null);
      const priorBrand: KitBrand = !prior?.kitBrand || prior.kitBrand === "other" ? "oura" : prior.kitBrand;
      setKitBrand(priorBrand);
      setKitTab(priorBrand);
    }
    if (id === "ring" && prior?.circMm != null) setDiameterMm(+Math.min(RING_MAX_MM, Math.max(RING_MIN_MM, prior.circMm / Math.PI)).toFixed(1));
    if (id === "strip" && prior?.circMm != null) setStripMm(Math.min(STRIP_MAX_MM, Math.max(STRIP_MIN_MM, prior.circMm)));
    if (id === "strip") {
      setStripGuide(true);
      return;
    }
    if (id === "ring") {
      setPending(id);
      // the screen was calibrated already: go straight to the ring (use "Recalibrate screen" to do it again)
      setScreen(calibration ? "ring" : "cal");
      return;
    }
    setScreen(id === "known" ? "known" : "kitSizer");
  };

  const settle = (list: FlowReading[]) => {
    const decision = decideReadings(list);
    if (decision.d === "recommend") {
      setReadings(list);
      setResult({ us: decision.us, okCount: decision.okCount });
      setMsg(null);
      setScreen("result");
      return;
    }
    if (decision.d === "next") {
      if (idx + 1 < picks.length) {
        resetFinger(idx + 1);
        setMsg(nextFingerAdvice(picks, idx)?.body ?? "Try the next finger.");
      } else {
        setScreen("kit");
      }
      return;
    }
    if (decision.d === "more") return;
    setReadings(list);
    setMsg(
      decision.why === "sizes"
        ? "Your measurements point to different sizes. Remeasure this finger."
        : "Your measurements don't agree yet. Add one more method.",
    );
    setScreen("hub");
  };

  const commit = (reading: FlowReading) => {
    if (link) {
      // computer side of a short link: send the measurement to the phone and stop here
      setReadings([reading]);
      putLink(link.code, { result: reading }).catch(() => {});
      setScreen("linkdone");
      return;
    }
    setReadings((list) => [...list.filter((item) => item.id !== reading.id), reading]);
    // the table on the result screen selects the most reliable method with a size
    setPicked(null);
    setCameraMatched(false);
    setResult(null);
    setMsg(null);
    setScreen("result");
  };

  const goBack = () => {
    if (screen === "hub") {
      if (ohSession && mobile) {
        // phone: the step before the methods is the phone's Recommended size page (same measurement)
        setReopen(true);
        setScreen("pair");
      } else setScreen(ohSession ? "sizes" : "gender");
    }
    else if (screen === "kit") setScreen(readings.length > 0 ? "result" : "hub");
    else if (screen === "result") setScreen("hub");
    else setScreen(origin);
  };

  /** back from the calibration / ring / paper strip screens (on a computer opened from a link there is no methods page) */
  const methodBack = () => {
    if (!link) return setScreen(origin);
    if (screen === "cal") {
      if (link.method === "strip") setStripGuide(true);
      return;
    }
    setScreen("cal");
  };

  const goPrev = () => {
    if (screen === "pair") {
      setPaired(false);
      setScreen("gender");
    } else if (screen === "sizes") {
      setOhSession(null);
      setPaired(false);
      setCheckedHands([]);
      setScreen(mobile ? "pair" : "gender");
    } else goBack();
  };

  // phone: wait for the computer to open the link and send the measurement back.
  // It keeps listening afterwards, so a "Measure again" on the computer updates the result on the phone too.
  const shareRev = useRef(0);
  useEffect(() => {
    if (!shareCode) return;
    shareRev.current = 0;
    let alive = true;
    const timer = window.setInterval(() => {
      getLink(shareCode)
        .then((state) => {
          if (!alive) return;
          if (state.opened) setShareOpened(true);
          const rev = state.rev ?? (state.result ? 1 : 0);
          if (state.result && rev > shareRev.current) {
            shareRev.current = rev;
            commit({ ...state.result, id: state.method });
          }
        })
        .catch(() => {});
    }, 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareCode]);

  const copyShareLink = async (note = "Link copied") => {
    if (!shareCode) return;
    const url = linkUrl(shareCode);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const area = document.createElement("textarea");
      area.value = url;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setShareNote(note);
    window.setTimeout(() => setShareNote(null), 2500);
  };

  const title =
    screen === "gender" || screen === "pair" || screen === "sizes" || screen === "hub"
      ? "Find your size"
      : screen === "kit"
        ? "Sizing kit"
        : screen === "cal" || screen === "ring" || screen === "strip" || screen === "result" || screen === "share" || screen === "linkdone"
          ? "Find your size"
          : "Measure";

  const resultLoose = Boolean(
    result && !cameraMatched && readings.some((reading) => reading.color === "red") && !readings.some((reading) => reading.color === "green"),
  );
  const scaleMe = resultLoose ? 2 : 1;

  const ringHolePx = calibration ? diameterMm / calibration.mmPerPx : 0;

  const persistCalibration = () => {
    const next: StoredCalibration = {
      mmPerPx: mmPerPxFromOutline(cardHeightPx, CARD_HEIGHT_MM),
      objectId: "credit-card",
      scale: calScale,
      savedAt: Date.now(),
    };
    saveCalibration(next);
    setCalibration(next);
    return next;
  };

  const onPaired = useCallback((done: OneHandSession) => {
    setOhSession(done);
    const view = sizeRows(done);
    // a new measurement: no finger is selected, the customer chooses
    if (view) {
      setCheckedHands((hands) => (hands.includes(view.hand) ? hands : [...hands, view.hand]));
    }
    setOhPicked(false);
    setScreen("sizes");
  }, []);

  // The phone pressed "Continue on desktop": select the finger it chose (once per press, never again on a later visit).
  const fingerSynced = useRef<Record<string, number>>({});
  useEffect(() => {
    if (screen !== "sizes" || !ohSession) return;
    const id = ohSession.id;
    let stop = false;
    const check = () =>
      getSession(id)
        .then((next) => {
          const finger = doneFinger(next.activity);
          if (stop || !finger || !next.activity || next.activity.at <= (fingerSynced.current[id] ?? 0)) return;
          fingerSynced.current[id] = next.activity.at;
          const view = sizeRows(next);
          if (view?.rows.some((row) => row.finger === finger && row.size != null)) {
            setOhFinger(finger);
            setOhPicked(true);
          }
        })
        .catch(() => {});
    check();
    const timer = setInterval(check, 1500);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [screen, ohSession]);

  const [retakeKey, setRetakeKey] = useState(0);
  // a new photo of one finger on the phone that is already connected (no QR code): the finger we are waiting for
  const [retakeWait, setRetakeWait] = useState<FingerKey | null>(null);
  // waiting: asking the phone · connected: its camera is open · measuring: the photo is being measured
  const [retakeStage, setRetakeStage] = useState<"waiting" | "connected" | "measuring">("waiting");
  useEffect(() => {
    if (!retakeWait || !ohSession) return;
    const id = ohSession.id;
    const finger = retakeWait;
    let stop = false;
    let cleared = false; // the phone emptied the session: the next complete one is the new photo
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > 4 * 60 * 1000) {
        setRetakeWait(null);
        setRetakeNote("We didn't receive a new photo. Your previous size is kept.");
        return;
      }
      getSession(id)
        .then((next) => {
          if (stop) return;
          if (!next.complete) {
            cleared = true;
            setRetakeStage(next.processing ? "measuring" : "connected");
            return;
          }
          if (!cleared) return;
          setRetakeWait(null);
          applyFingerRetake(next, finger);
        })
        .catch(() => {});
    }, 1500);
    return () => {
      stop = true;
      clearInterval(timer);
    };
    // applyRetake only reads state that is current when the new photo arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retakeWait, ohSession?.id]);
  // the toast under a retake disappears by itself
  useEffect(() => {
    if (!retakeNote) return;
    const timer = setTimeout(() => setRetakeNote(null), 5000);
    return () => clearTimeout(timer);
  }, [retakeNote]);

  /** A new photo of ONE finger from the sizes page: only that finger gets its new size, the other fingers are left as they were. */
  const applyFingerRetake = (done: OneHandSession, finger: FingerKey) => {
    const fresh = sizeRows(done);
    const row = fresh?.rows.find((item) => item.finger === finger);
    if (!ohSession || !fresh || !row || row.size == null) {
      setRetakeNote("We couldn't size this finger from the new photo. Try again, flat hand and good light.");
      return;
    }
    const before = sizeRows(ohSession);
    const entry = done.sizes?.[fresh.hand]?.[finger];
    if (before && before.hand === fresh.hand && entry && ohSession.sizes?.[fresh.hand]) {
      // same hand: keep every other finger exactly as it was
      setOhSession({ ...ohSession, sizes: { ...ohSession.sizes, [fresh.hand]: { ...ohSession.sizes[fresh.hand]!, [finger]: entry } } });
    } else {
      setOhSession(done);
    }
    setOhFinger(finger);
    setOhPicked(true);
    setRetakeNote(`New size for your ${row.label.toLowerCase()}: US ${row.display}.`);
  };

  /** A new photo of the same hand: it replaces the camera size only when the size is different. */
  const applyRetake = (done: OneHandSession, finger?: FingerKey) => {
    setRetakeOpen(false);
    setRetakeKey((n) => n + 1);
    const view = sizeRows(done);
    const wanted = finger ?? ohFinger;
    const row = view?.rows.find((item) => item.finger === wanted);
    const beforeHand = ohSession ? sizeRows(ohSession)?.hand : undefined;
    const otherHand = view && beforeHand && view.hand !== beforeHand ? `You measured your ${beforeHand} hand before; this photo is your ${view.hand} hand. ` : "";
    if (!view || !row || row.size == null) {
      setRetakeNote(`${otherHand}We couldn't size your finger from the new photo. Your previous size is kept.`);
      return;
    }
    const also = row.between ? (row.between[0] === row.size ? row.between[1] : row.between[0]) : null;
    const same = row.size === aiSize && (also ?? null) === (aiAlso ?? null);
    if (same) {
      setRetakeNote(`${otherHand}New photo, same size. Nothing changed.`);
      return;
    }
    setOhSession(done);
    setOhFinger(wanted);
    setOhPicked(true);
    setAiSize(row.size);
    setAiAlso(also);
    const saved: CameraSize = { finger: wanted, hand: view.hand, gender, size: row.size, also, display: row.display, at: Date.now() };
    setCameraSize(saved);
    try {
      window.localStorage.setItem(cameraKey(test), JSON.stringify(saved));
    } catch {
      /* storage unavailable: the size still travels with the outcome */
    }
    setComfortFingers(view.rows.filter((item) => !row.between && item.size === row.size && item.finger !== "thumb").map((item) => item.label.replace(" finger", "").toLowerCase()));
    setPicks([{ hand: view.hand, finger: wanted === "little" ? "pinky" : wanted }]);
    setPicked(null);
    setRetakeNote(`${otherHand}New size from your new photo: ${row.display}.`);
  };

  const confirmSize = (sessionArg?: OneHandSession, fingerArg?: FingerKey) => {
    const sess = sessionArg ?? ohSession;
    if (!fingerArg && !ohPicked) return;
    const chosen = fingerArg ?? ohFinger;
    const view = sess ? sizeRows(sess) : null;
    const row = view?.rows.find((item) => item.finger === chosen);
    if (!view || !row) return;
    if (sess) publishActivity(sess.id, `pc:${chosen}`).catch(() => {});
    // "Change finger" and the same finger is picked again: nothing changes, so the other measurements are kept
    const sameFinger = readings.length > 0 && cameraSize != null && cameraSize.finger === chosen && cameraSize.hand === view.hand;
    // A finger without a size can still continue: the methods table then starts with no camera size.
    if (row.size == null) {
      setAiSize(null);
      setAiAlso(null);
      setCameraSize(null);
      setComfortFingers([]);
    } else {
      setAiSize(row.size);
      setAiAlso(row.between ? (row.between[0] === row.size ? row.between[1] : row.between[0]) : null);
      const saved: CameraSize = {
        finger: chosen,
        hand: view.hand,
        gender,
        size: row.size,
        also: row.between ? (row.between[0] === row.size ? row.between[1] : row.between[0]) : null,
        display: row.display,
        at: Date.now(),
      };
      setCameraSize(saved);
      try {
        window.localStorage.setItem(cameraKey(test), JSON.stringify(saved));
      } catch {
        /* storage unavailable: the size still travels with the outcome */
      }
      setComfortFingers(
        view.rows
          .filter((item) => !row.between && item.size === row.size && item.finger !== "thumb")
          .map((item) => item.label.replace(" finger", "").toLowerCase()),
      );
    }
    setPicks([{ hand: view.hand, finger: chosen === "little" ? "pinky" : chosen }]);
    setIdx(0);
    if (!sameFinger) setReadings([]);
    setPicked(null);
    setCameraMatched(false);
    setResult(null);
    setMsg(null);
    setScreen(sameFinger ? "result" : "hub");
  };

  let body: ReactNode = null;
  let footer: ReactNode = null;

  if (screen === "gender") {
    body = <GenderStep gender={gender} onGender={setGender} />;
    footer = (
      <div className="velia-f-row center">
        <Pill
          disabled={!gender}
          onClick={() => {
            if (!gender) return;
            setOneHand("auto");
            setOhFinger("little");
            setCheckedHands([]);
            setPaired(false);
            setResume(false);
            setReopen(false);
            setOhSession(null);
            setScreen("pair");
          }}
        >
          Continue
        </Pill>
      </div>
    );
  }

  if (screen === "pair" && gender) {
    body = (
      <OneHandPair
        key={`${pairKey}-${reopen ? "reopen" : "new"}`}
        test={test}
        gender={gender}
        hand={oneHand}
        resume={resume}
        reopenId={reopen && ohSession ? ohSession.id : undefined}
        initialFinger={reopen ? ohFinger : undefined}
        onLeave={
          mobile
            ? () => {
                setPaired(false);
                setScreen("gender");
              }
            : undefined
        }
        onRestart={() => {
          setOhSession(null);
          setReopen(false);
          setPaired(false);
          setPairKey((n) => n + 1);
        }}
        onConnectedChange={setPaired}
        onComplete={(done, finger) => {
          if (mobile && finger) {
            // phone: its own sizes page already picked the finger, go straight to the methods
            setOhSession(done);
            setOhFinger(finger);
            setReopen(false);
            const doneHand = sizeRows(done)?.hand;
            if (doneHand) setCheckedHands((hands) => (hands.includes(doneHand) ? hands : [...hands, doneHand]));
            confirmSize(done, finger);
          } else onPaired(done);
        }}
      />
    );
    footer = (
      <div className="velia-f-row">
        <Pill
          tone="light"
          back
          onClick={() => {
            setPaired(false);
            setScreen("gender");
          }}
        >
          Back
        </Pill>
      </div>
    );
  }

  if (screen === "sizes" && ohSession) {
    body = (
      <OneHandSizes
        session={ohSession}
        test={test}
        selected={ohPicked ? ohFinger : null}
        onSelect={(finger) => {
          setOhFinger(finger);
          setOhPicked(true);
          // tell the phone: the choice is made on the computer
          if (ohSession) publishActivity(ohSession.id, `pc:${finger}`).catch(() => {});
        }}
        retaking={retakeWait}
        retakeStage={retakeStage}
        onRetakeHere={(finger) => {
          if (!ohSession) return;
          setRetakeStage("waiting");
          setRetakeWait(finger);
          publishRetake(ohSession.id, finger).catch(() => {
            setRetakeWait(null);
            setRetakeNote("We couldn't reach your phone. Scan the QR code again to retake the photo.");
          });
        }}
        onCancelRetake={() => setRetakeWait(null)}
        onRetake={() => {
          // try the other hand: straight to a new QR code, asking for the other hand
          const shown = sizeRows(ohSession)?.hand ?? (oneHand === "auto" ? "right" : oneHand);
          setOneHand(shown === "left" ? "right" : "left");
          setOhSession(null);
          setPaired(false);
          setResume(false);
          setReopen(false);
          setPairKey((n) => n + 1);
          setScreen("pair");
        }}
      />
    );
    footer = (
      <div className="velia-f-row">
        <Pill
          tone="light"
          back
          onClick={() => {
            setOhSession(null);
            setPaired(false);
            setCheckedHands([]);
            setScreen(mobile ? "pair" : "gender");
          }}
        >
          Back
        </Pill>
        {!test && (
          <div className="oh-continue-wrap">
            <Pill disabled={!ohPicked} onClick={() => confirmSize()}>Continue</Pill>
          </div>
        )}
      </div>
    );
  }

  if (screen === "hub") {
    body = (
      <div className="velia-page">
        <div className="velia-head">
          {aiSize == null && readings.length === 0 ? (
            <h1 className="velia-h1 oh-long">
              The photo couldn&apos;t size your {fingerLabel}.{" "}
              <span style={{ color: "var(--blue)" }}>Pick a method to get your size.</span>
            </h1>
          ) : readings.length > 0 ? (
            <h1 className="velia-h1 oh-long">
              {hubText.lead} <span style={{ color: "var(--blue)" }}>{hubText.accent}</span>
            </h1>
          ) : pickMode ? (
            <>
              <h1 className="velia-h1 oh-long">
                Your photo says <span style={{ color: "var(--blue)" }}>US {aiText}</span> on your {fingerLabel}.{" "}
                <span style={{ color: "var(--blue)" }}>Choose another method to confirm it.</span>
              </h1>
            </>
          ) : (
            <>
              <h1 className="velia-h1">Measure your {fingerLabel}</h1>
              <p className="velia-desc">Each method shows its own result. Finish after two, or keep measuring through all four.</p>
            </>
          )}
        </div>
        {msg && !pickMode && <div className="msg blue">{msg}</div>}
        {pickMode ? (
          <div className="velia-pick" role="group" aria-label="Method">
            {PICK_CARDS.map((card) => (
              <button
                key={card.id}
                type="button"
                disabled={methodUsed(card.id)}
                className="velia-pick-card"
                onClick={() => openPick(card.id)}
              >
                <span className={`velia-pick-art ${card.id}`} aria-hidden>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="art" src={PICK_ART[card.id as keyof typeof PICK_ART]} alt="" draggable={false} />
                </span>
                <span className="txt">
                  <b>{card.title}</b>
                  <span className="sub">
                    {card.sub.split("\n").map((line, i) => (
                      <span key={i} className="ln">{line}</span>
                    ))}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="velia-methods" hidden={pickMode}>
          {METHODS.map((method) => {
            const saved = readings.find((reading) => reading.id === method.id);
            const chip = saved ? readingChip(saved) : null;
            const sub =
              saved?.circMm != null
                ? `Measured ${formatMm(saved.circMm, 1)} mm`
                : saved?.tooLarge && saved.enteredUs != null
                  ? `Entered US ${saved.enteredUs}`
                  : method.sub;
            return (
              <button
                key={method.id}
                type="button"
                className="velia-method"
                disabled={Boolean(saved)}
                onClick={() => openMethod(method.id)}
              >
                <span className="tx">
                  <b>{method.title}</b>
                  <span>{sub}</span>
                </span>
                {saved && chip ? (
                  <span className={chip.className}>{chip.label}</span>
                ) : (
                  <img className="arr" src="/velia/icon-arrow.svg" alt="" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
    footer = (
      <div className="velia-f-row">
        <Pill tone="light" back onClick={goBack}>Back</Pill>
        <div className="velia-f-right">
          {readings.length > 0 && (
            <Pill tone="light" onClick={() => setScreen("result")}>See my table</Pill>
          )}
          {!pickMode && readings.length < 4 && (
            <Pill
              onClick={() => {
                const next = METHODS.find((m) => !readings.some((r) => r.id === m.id));
                if (next) openMethod(next.id);
              }}
            >
              Continue
            </Pill>
          )}
        </div>
      </div>
    );
  }

  if (screen === "known") {
    const sysSizes = knownSys === "mm" ? null : SYSTEM_SIZES[knownSys];
    const pickedLabel = knownSys === "mm" ? euText(knownMm) : knownPick != null ? `${SYSTEM_NAME[knownSys]} ${knownPick}` : null;
    body = (
      <div className="velia-page">
        <div className="velia-head">
          <h1 className="velia-h1">Convert my ring size</h1>
          <p className="velia-desc">From a jeweler or another ring sizing kit</p>
        </div>
        <div className="seg velia-region" role="group" aria-label="Size system" style={{ width: "100%" }}>
          {(["mm", "us", "uk"] as const).map((sys) => (
            <button
              key={sys}
              type="button"
              className={knownSys === sys ? "on" : ""}
              aria-pressed={knownSys === sys}
              onClick={() => {
                setKnownSys(sys);
                setKnownPick(null);
              }}
            >
              {SYSTEM_NAME[sys]}
            </button>
          ))}
        </div>
        {sysSizes ? (
          <>
            <div className="velia-grid velia-known-grid" style={{ maxHeight: "min(272px, 42vh)", overflowY: "auto", alignContent: "start" }}>
              {sysSizes.map((size) => (
                <button
                  key={size.label}
                  type="button"
                  className={`gchip ${knownPick === size.label ? "on" : ""}`}
                  onClick={() => {
                    setKnownPick(size.label);
                    setKnownMm(Math.min(80, Math.max(40, size.mm)));
                  }}
                >
                  {size.label}
                </button>
              ))}
            </div>
            {knownSys === "eu" && <p className="velia-desc" style={{ marginTop: 12 }}>EU (ISO) sizes are the inner circumference in mm.</p>}
          </>
        ) : (
          <div className="velia-known" style={{ flexDirection: "column", gap: 28 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 24 }}>
              <button type="button" aria-label="Smaller" className="pill light" style={{ width: 40, padding: 0 }} onClick={() => setKnownMm((v) => Math.max(40, +(v - 0.1).toFixed(1)))}>−</button>
              <div style={{ minWidth: 120, textAlign: "center" }}>
                <p className="velia-desc" style={{ margin: 0 }}>EU size, inner circumference in mm</p>
                <p className="velia-h1" style={{ fontSize: 56, lineHeight: 1, marginTop: 8 }}>{knownMm.toFixed(1)}</p>
                {(() => {
                  const r = knownReading(knownMm);
                  const text = r.noMatch ? "Not in our sizes" : r.tooLarge ? "Bigger than our sizes" : r.belowChart ? "Smaller than our sizes" : r.us != null ? `US ${r.us}` : null;
                  return text ? <p className="velia-desc" style={{ margin: "10px 0 0", fontSize: 18, color: "#0a0a0a" }}>{text}</p> : null;
                })()}
              </div>
              <button type="button" aria-label="Larger" className="pill light" style={{ width: 40, padding: 0 }} onClick={() => setKnownMm((v) => Math.min(80, +(v + 0.1).toFixed(1)))}>+</button>
            </div>
            <input
              type="range"
              className="velia-range"
              style={{ width: "min(420px, 80%)" }}
              min={40}
              max={80}
              step={0.1}
              value={knownMm}
              onChange={(event) => setKnownMm(+(+event.target.value).toFixed(1))}
              aria-label="Circumference in millimetres"
            />
          </div>
        )}
      </div>
    );
    footer = (
      <div className="velia-f-row">
        <Pill tone="light" back onClick={goBack}>Back</Pill>
        <Pill disabled={pickedLabel == null} onClick={() => commit({ ...knownReading(knownMm), enteredSys: knownSys, enteredPick: knownSys === "mm" ? undefined : knownPick ?? undefined })}>
          {pickedLabel ? `Save ${pickedLabel}` : "Save"}
        </Pill>
      </div>
    );
  }

  if (screen === "kitSizer") {
    body = (
      <div className="velia-page">
        <div className="velia-head">
          <h1 className="velia-h1">Which sizer felt comfortable on your {fingerLabel}?</h1>
          <p className="velia-desc">Pick the size you&apos;d happily wear all day.</p>
        </div>
        <div className="seg velia-region" role="group" aria-label="Sizing kit brand" style={{ width: "100%" }}>
          {KIT_TABS.map((tab) => (
            <button key={tab.id} type="button" className={kitTab === tab.id ? "on" : ""} aria-pressed={kitTab === tab.id} onClick={() => setKitTab(tab.id)}>
              {tab.label}
            </button>
          ))}
        </div>
        <div className="velia-grid">
          {COMPETITOR_US_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              className={`gchip ${kitUs === size && kitBrand === kitTab ? "on" : ""}`}
              onClick={() => {
                setKitUs(size);
                setKitBrand(kitTab);
              }}
            >
              {size}
            </button>
          ))}
        </div>
      </div>
    );
    footer = (
      <div className="velia-f-row">
        <Pill tone="light" back onClick={goBack}>Back</Pill>
        <Pill
          disabled={kitUs == null}
          onClick={() => {
            if (kitUs == null) return;
            if (kitBrand === "ultrahuman") {
              const ind = stockedFromIndianUs(kitUs);
              if (!ind) return;
              if (typeof ind === "string") {
                // no Velia size for this Indian ring size: 5 is below our range, 13 and 14 above it, 8 / 10 / 12 have no match
                commit({ id: "kit", circMm: null, us: null, color: "black", tooLarge: ind !== "below", belowChart: ind === "below", noMatch: ind === "no-match", enteredUs: kitUs, kitBrand });
                return;
              }
              commit({ ...readingFromCirc("kit", fitBandFor(ind).referenceMm), enteredUs: kitUs, kitBrand });
              return;
            }
            const stocked = stockedFromCompetitorUs(kitUs);
            if (!stocked) return;
            if (stocked === "smaller-finger") {
              commit({ id: "kit", circMm: null, us: null, color: "black", tooLarge: true, enteredUs: kitUs, kitBrand });
              return;
            }
            commit({ ...readingFromCirc("kit", fitBandFor(stocked).referenceMm), enteredUs: kitUs, kitBrand });
          }}
        >
          Continue
        </Pill>
      </div>
    );
  }

  if (screen === "cal") {
    body = (
      <div className="velia-page">
        <div className="velia-head">
          <h1 className="velia-h1">First, calibrate your screen</h1>
          <p className="velia-desc">
            Hold any bank or loyalty card against the screen and resize the outline to match it. Only needed once.
          </p>
        </div>
        <div className="velia-note slim">
          <img src="/velia/icon-info-blue.svg" alt="" />
          <span>Nothing is scanned. We don&apos;t read or store any card data.</span>
        </div>
        <div className="velia-card-zone" aria-label="Card outline" ref={zoneRef}>
          <div
            className="velia-card-outline"
            style={{ width: cardWidthPx, height: cardHeightPx }}
          />
        </div>
        {calScale >= maxCalScale - 0.005 && maxCalScale < 3.8 && (
          <p className="velia-cal-hint">Card too big for this window? Zoom the browser out a little (Ctrl and −).</p>
        )}
      </div>
    );
    footer = (
      <SliderFoot
        min={0.4}
        max={maxCalScale}
        step={0.01}
        nudge={0.02}
        value={calScale}
        onChange={setCalScale}
        onBack={methodBack}
        onContinue={() => {
          persistCalibration();
          setScreen(pending === "strip" ? "strip" : pending === "ring" ? "ring" : origin);
        }}
        ariaLabel="Card scale"
      />
    );
  }

  if (screen === "ring" && calibration) {
    const ringNow = measuredReading("ring", diameterToCircumference(diameterMm));
    const ringSizeLabel = ringNow.belowChart
      ? "Smaller than our sizes"
      : ringNow.tooLarge
        ? "Bigger than our sizes"
        : ringNow.us != null
          ? `Size ${ringNow.us}`
          : `Inner diameter ${formatMm(diameterMm, 1)} mm`;
    body = (
      <div className="velia-page">
        <div className="velia-head">
          <h1 className="velia-h1">Fit the circle to your ring</h1>
          <p className="velia-desc">Lay the ring flat on the screen and resize the circle to its inner edge.</p>
          <div className="velia-links-row">
            <button type="button" className="velia-link" onClick={() => setReopenGuide("ring")}>How does this work?</button>
            <button
              type="button"
              className="velia-link"
              onClick={() => {
                setPending("ring");
                setScreen("cal");
              }}
            >
              Recalibrate screen
            </button>
          </div>
        </div>
        <div className="velia-ring-zone" aria-label="Ring outline">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/velia/ring-circle.svg"
            alt=""
            style={{ width: ringHolePx, height: ringHolePx }}
          />
        </div>
      </div>
    );
    footer = (
      <SliderFoot
        label={ringSizeLabel}
        min={RING_MIN_MM}
        max={RING_MAX_MM}
        step={0.1}
        nudge={0.1}
        value={diameterMm}
        onChange={setDiameterMm}
        onBack={methodBack}
        onContinue={() => commit(measuredReading("ring", diameterToCircumference(diameterMm)))}
        ariaLabel="Ring inner diameter"
      />
    );
  }

  if (screen === "strip" && calibration) {
    const stripNow = measuredReading("strip", stripMm);
    const stripSizeLabel = stripNow.belowChart
      ? "Smaller than our sizes"
      : stripNow.tooLarge
        ? "Bigger than our sizes"
        : stripNow.us != null
          ? `Size ${stripNow.us}`
          : `Strip length ${formatMm(stripMm, 1)} mm`;
    body = (
      <div className="velia-page">
        <div className="velia-title-row">
          <h1 className="velia-h1">Paper strip</h1>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="velia-link"
              onClick={() => {
                setPending("strip");
                setScreen("cal");
              }}
            >
              Recalibrate screen
            </button>
          </div>
        </div>
        <div className="velia-steps">
          <div className="velia-step">
            <span>Step 1</span>
            <div className="vs-art hand">
              <img src={`/velia/strip/step1-${current?.hand ?? "left"}-${current?.finger === "pinky" ? "little" : current?.finger ?? "ring"}.png`} alt="A paper strip wrapped around the finger, the end overlapping" draggable={false} />
            </div>
            <p>Wrap a strip around your {fingerLabel}.</p>
          </div>
          <div className="velia-step">
            <span>Step 2</span>
            <div className="vs-art hand">
              <img src={`/velia/strip/step2-${current?.hand ?? "left"}-${current?.finger === "pinky" ? "little" : current?.finger ?? "ring"}.png`} alt="A pen drawing one line across both layers of the strip" draggable={false} />
            </div>
            <p>Draw one line across both ends.</p>
          </div>
          <div className="velia-step">
            <span>Step 3</span>
            <div className="vs-art flat">
              <img src="/velia/strip/step3.png" alt="The strip laid on the ruler, the first line on 0 and the blue line on the second" draggable={false} />
            </div>
            <p>First line on 0, blue line on the second.</p>
          </div>
        </div>
        <StripRuler
          mmPerPx={calibration.mmPerPx}
          lengthMm={stripMm}
          onLengthChange={setStripMm}
        />
      </div>
    );
    footer = (
      <SliderFoot
        label={stripSizeLabel}
        min={STRIP_MIN_MM}
        max={STRIP_MAX_MM}
        step={0.5}
        nudge={0.5}
        value={stripMm}
        onChange={setStripMm}
        onBack={methodBack}
        onContinue={() => commit(measuredReading("strip", stripMm))}
        ariaLabel="Strip length"
      />
    );
  }

  if (screen === "result") {
    // the photo gives one size, or two when the finger sits between sizes (lo < hi)
    const camRaw = aiSize != null ? { lo: aiAlso != null ? Math.min(aiSize, aiAlso) : aiSize, hi: aiAlso != null ? Math.max(aiSize, aiAlso) : aiSize, two: aiAlso != null } : null;
    // once another method settles which of the two sizes it is, the other size is removed from the camera rows
    let settled: number | null = null;
    if (camRaw?.two) {
      for (const id of ["known", "kit", "ring", "strip"] as const) {
        const reading = readings.find((item) => item.id === id);
        const x = reading && reading.us != null && !reading.belowChart && !reading.tooLarge ? Number(reading.us) : null;
        if (x == null) continue;
        if (x === camRaw.lo) settled = camRaw.lo;
        else if (x === camRaw.hi || (x > camRaw.lo && x < camRaw.hi)) settled = camRaw.hi;
        if (settled != null) break;
      }
    }
    const cam = camRaw?.two && settled != null ? { lo: settled, hi: settled, two: false } : camRaw;
    // when the photo gives two sizes the camera is shown as two rows (tight / comfortable)
    const tableRows = TABLE_ROWS.flatMap((row) =>
      row.id === "camera" && cam?.two
        ? [
            { id: "cameraLo" as RowId, title: "Camera · tight", sub: "Your photo", sure: false },
            { id: "camera" as RowId, title: "Camera · comfortable", sub: "Your photo", sure: false },
          ]
        : [row],
    );
    const sizeOf = (id: RowId): number | null | undefined => {
      if (id === "cameraLo") return cam ? cam.lo : null;
      if (id === "camera") return cam ? cam.hi : null;
      const reading = readings.find((item) => item.id === id);
      if (!reading) return undefined;
      return reading.us != null && !reading.belowChart && !reading.tooLarge ? Number(reading.us) : null;
    };
    const firstSized = tableRows.find((row) => sizeOf(row.id) != null)?.id ?? null;
    const selId: RowId | null = picked && tableRows.some((row) => row.id === picked) && sizeOf(picked) != null ? picked : firstSized;
    const selRow = tableRows.find((row) => row.id === selId) ?? null;
    const camSel = selId === "camera" || selId === "cameraLo";
    const camChosen = picked === "camera" || picked === "cameraLo";
    const enteredKit = readings.find((item) => item.id === "kit")?.enteredUs ?? null;
    const rowSize = selId ? (sizeOf(selId) as number) : null;
    const anyTried = readings.length > 0;
    const selReading = readings.find((item) => item.id === selId);
    const selColor = selReading?.color ?? "green";

    // what we tell the customer, from the photo size(s) and the size of the selected method
    const retakeHint = "Pick another method to make sure about your size, or retake the photo of your finger.";
    let finalSize: number | null = rowSize;
    let big: string = rowSize != null ? String(rowSize) : "–";
    let fit: string | null = null;
    let note: string | null = null;
    let verdictLoose = false;
    let mismatch = false;
    if (camSel && cam?.two) {
      if (!camChosen) {
        big = `${cam.lo} or ${cam.hi}`;
        finalSize = cam.hi;
        fit = `${cam.lo} for a tight fit, ${cam.hi} for a comfortable fit.`;
        note = `For a comfortable and slightly loose fit that's 100% accurate, take ${cam.hi}. To make sure, try another method.`;
      } else if (selId === "cameraLo") {
        big = String(cam.lo);
        finalSize = cam.lo;
        fit = `${cam.lo} will feel tight.`;
        note = `For a comfortable, slightly loose fit, pick ${cam.hi}. To make sure, try another method.`;
      } else {
        big = String(cam.hi);
        finalSize = cam.hi;
        fit = `${cam.hi} should feel comfortable, a little loose.`;
        note = "To make sure, press Back and add another method.";
      }
    } else if (selId && !camSel && camRaw && rowSize != null) {
      if (camRaw.two) {
        if (rowSize === camRaw.hi || rowSize === camRaw.lo) {
          finalSize = rowSize;
          fit = `${rowSize} should be comfortable.`;
        } else if (rowSize > camRaw.lo && rowSize < camRaw.hi) {
          finalSize = camRaw.hi;
          fit = `${camRaw.hi} should be loose and comfortable.`;
          verdictLoose = true;
        } else mismatch = true;
      } else if (rowSize === camRaw.lo) {
        fit = `Your perfect size is ${rowSize}.`;
      } else mismatch = true;
      if (mismatch) {
        fit = "Your sizes don't match yet.";
        note = retakeHint;
      }
      if (finalSize != null) big = String(finalSize);
    }
    // The message and the size come from the rules of ring-size-method-combinations.xlsx (src/lib/onehand/result-rules.ts).
    // A method that was picked by hand in the table keeps its own size; otherwise the rule decides.
    const camPair = camRaw ? { lo: camRaw.lo, hi: camRaw.hi } : null;
    const ruleRes = ruleMessage({
      camera: camPair,
      others: (["known", "kit", "ring", "strip"] as const).flatMap((id) => {
        const reading = readings.find((item) => item.id === id);
        if (!reading) return [];
        const us = reading.us != null && !reading.belowChart && !reading.tooLarge ? Number(reading.us) : null;
        // an odd size from the kit (5, 7, 9, 11) was rounded up to the chart: it sits "between" the two camera sizes
        const between = us != null && camPair != null && camRaw?.two === true && us === camPair.hi && reading.enteredUs != null && reading.enteredUs % 2 === 1 && reading.enteredUs === us - 1 ? reading.enteredUs : undefined;
        return [{ id, us, between, shown: shownFor(id, us, reading), label: labelFor(id, reading), entered: us == null ? reading.enteredUs ?? undefined : undefined, dir: us == null && !reading.noMatch ? (reading.tooLarge ? ("above" as const) : reading.belowChart ? ("below" as const) : undefined) : undefined, noMatch: us == null && reading.noMatch ? true : undefined }];
      }),
    });
    // the main sentence, then smaller lines under it (sizing kit match, comfort line, sizing kit line)
    const [mainMsg, ...subMsgs] = ruleRes.message.split("\n");
    const pickedNow = picked != null && tableRows.some((row) => row.id === picked) && sizeOf(picked) != null;
    const selSize = pickedNow ? finalSize : ruleRes.size;
    // the methods disagree and no size is recommended yet: keep the dash as the size, with one blue line under it
    const measuredSizes = [...new Set(tableRows.map((row) => sizeOf(row.id)).filter((v): v is number => v != null))].sort((a, b) => a - b);
    const disagree = selSize == null && measuredSizes.length >= 2;
    const bigShown = disagree ? "–" : big;
    if (!pickedNow) big = ruleRes.size != null ? String(ruleRes.size) : "–";
    const sizes = new Set(tableRows.map((row) => sizeOf(row.id)).filter((v): v is number => v != null));
    const loose = verdictLoose || (fit == null && selColor === "red");
    const snug = fit == null && selColor === "black";
    const sizedRows = tableRows.filter((row) => sizeOf(row.id) != null);
    const agree = sizedRows.filter((row) => sizeOf(row.id) === rowSize).length;
    const why: Record<RowId, string> = {
      cameraLo: "Photo estimate, can be inaccurate. To confirm, press Back and add another method.",
      known: "Jeweler sizing is the most accurate. If you are sure, press Done.",
      kit: "A real sizer on your finger is highly reliable. If you are sure, press Done.",
      camera: "Photo estimate, can be inaccurate. To confirm, press Back and add another method.",
      ring: "Ring match can be inaccurate. To confirm, press Back and add a jeweler or kit size.",
      strip: "Paper strip can be inaccurate. To confirm, press Back and add a jeweler or kit size.",
    };
    // the bar is a millimetre axis from US 6 to US 12; every method sits at its own measurement
    const mmOf = (id: RowId, size: number): number | null => {
      if (id === "known" || id === "ring" || id === "strip") {
        const c = readings.find((item) => item.id === id)?.circMm;
        if (c != null) return c;
      }
      if (id === "kit") {
        // the kit sits at the size the customer entered (the backend value can differ)
        const entered = Number(readings.find((item) => item.id === "kit")?.enteredUs);
        if (Number.isFinite(entered) && KIT_MM[entered] != null) return KIT_MM[entered];
      }
      return KIT_MM[size] ?? null;
    };
    const axisPos = (mm: number) => Math.min(98, Math.max(2, SCALE_PAD + ((mm - SCALE_TICKS[0].mm) / (SCALE_TICKS[3].mm - SCALE_TICKS[0].mm)) * (100 - 2 * SCALE_PAD)));
    const rawPins = sizedRows
      .filter((row) => !(camRaw?.two && (row.id === "cameraLo" || row.id === "camera")))
      .map((row) => {
        const x = sizeOf(row.id) as number;
        const mm = mmOf(row.id, x);
        return mm == null ? null : { at: axisPos(mm), mm, size: x, title: row.title, on: row.id === selId };
      })
      .filter((v): v is { at: number; mm: number; size: number; title: string; on: boolean } => v != null)
    // a photo that gives two sizes is one point, halfway between them
    // (it stays there even when another method has settled which of the two sizes it is)
    if (camRaw?.two && KIT_MM[camRaw.lo] != null && KIT_MM[camRaw.hi] != null) {
      const mid = (KIT_MM[camRaw.lo] + KIT_MM[camRaw.hi]) / 2;
      rawPins.push({ at: axisPos(mid), mm: mid, size: camRaw.lo, title: "Camera", on: selId === "camera" || selId === "cameraLo" });
    }
    rawPins.sort((u, v) => u.at - v.at);
    const merged: { at: number; text: string; on: boolean; level: number }[] = [];
    const levelEnd: number[] = [-100, -100, -100, -100, -100];
    for (const pin of rawPins) {
      // every method keeps its own point and chip, even when two measurements are almost the same
      merged.push({ at: pin.at, text: pin.title, on: pin.on, level: 0 });
    }
    // chips that would overlap go one level higher
    for (const pin of merged) {
      const w = ((pin.text.length * 6.6 + 24) / 650) * 100;
      const left = pin.at < 18 ? pin.at : pin.at > 82 ? pin.at - w : pin.at - w / 2;
      let level = levelEnd.findIndex((end) => left > end + 1);
      if (level < 0) level = levelEnd.length - 1;
      pin.level = level;
      levelEnd[level] = left + w;
    }
    const pins = merged;
    // the kit row shows the size the customer entered (the sizer of the other brand); the Velia size used for the result is unchanged
    const sizeText = (id: RowId, size: number | null | undefined) => (id === "kit" && enteredKit != null ? `US ${enteredKit}` : `US ${size}`);
    body = (
      <div className="velia-page">
        <div className={`velia-result vt-result ${loose ? "" : "fg"}`} data-rows={Math.min(5, tableRows.filter((row) => sizeOf(row.id) !== undefined).length)}>
          <div className="velia-res">
            <p className="cap">Your Velia size</p>
            <div className="vt-bigrow">
              <p className={`big ${bigShown.length > 3 ? "two" : ""}`}>{bigShown}</p>
              {(
                <>
                  <button
                    type="button"
                    className="vt-cmf-i"
                    aria-label="About the fit"
                    aria-expanded={cmfOpen}
                    onPointerDown={(event) => event.stopPropagation()}
                    onMouseEnter={() => !mobile && setCmfOpen(true)}
                    onMouseLeave={() => !mobile && setCmfOpen(false)}
                    onClick={(event) => {
                      event.stopPropagation();
                      setCmfOpen((on) => !on);
                    }}
                  >
                    i
                  </button>
                  {cmfOpen && <span className="vt-cmf-tip" role="tooltip">{COMFORT_LINE}</span>}
                </>
              )}
            </div>
            <p className={`vt-note vt-rule ${ruleRes.tone === "ok" || disagree ? "sure" : "risk"}`} data-rule={ruleRes.rule} role="status">
              {mainMsg}
              {subMsgs.filter((line) => line !== COMFORT_LINE).map((line) => <span key={line} className="vt-sub">{line}</span>)}
              {camSel && cam?.two && (
                <button type="button" className="vt-info" aria-label="How to be accurate" onClick={() => setInfoOpen(true)}>
                  i
                </button>
              )}
            </p>
            <p className="meta">{fingerLabel.charAt(0).toUpperCase() + fingerLabel.slice(1)}</p>
            <p className="vt-exchange">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#000" strokeWidth="1.3" strokeLinecap="round" aria-hidden>
                <circle cx="8" cy="8" r="6.5" />
                <path d="M8 7.2v4" />
                <circle cx="8" cy="4.9" r=".5" fill="#000" />
              </svg>
              <span>If the size isn&apos;t right, your first exchange is free</span>
            </p>
          </div>
        <div className="vt vt-compact">
          <div className="vt3" aria-label="Methods">
            {tableRows.filter((row) => sizeOf(row.id) !== undefined).map((row) => {
              const size = sizeOf(row.id);
              const isCam = row.id === "camera" || row.id === "cameraLo";
              const reading = readings.find((item) => item.id === row.id);
              const precise = row.id === "known" || row.id === "kit";
              // the list only shows what each method gave: the size comes from the rules, nothing is selected here
              return (
                <div key={row.id} className={`vt3-row ${size == null ? "none" : ""}`}>
                  <span className="vt3-method">
                    <b>{row.title}</b>
                  </span>
                  {size == null && enteredText(row.id, reading) && <span className="vt3-val vt3-ent">{enteredText(row.id, reading)}</span>}
                  <span className="vt3-val vt3-note">
                    {size == null
                      ? reading?.noMatch ? "Not in our sizes" : reading?.tooLarge ? "Bigger than our sizes" : reading?.belowChart ? "Smaller than our sizes" : "No size"
                      : row.id === "known" && reading?.enteredSys && reading.enteredSys !== "mm" && reading.enteredPick
                        ? reading.enteredSys === "us"
                          ? reading.enteredPick
                          : `${SYSTEM_NAME[reading.enteredSys]} ${reading.enteredPick}`
                        : row.id === "known" && reading?.enteredSys === "mm" && reading.circMm != null
                          ? euText(reading.circMm)
                          : sizeText(row.id, size).replace(/^US /, "")}
                  </span>
                  <button
                    type="button"
                    className={`vt3-chip ${precise ? "precise" : ""}`}
                    aria-haspopup="dialog"
                    aria-expanded={mtip != null}
                    onPointerEnter={(event) => {
                      if (event.pointerType === "mouse" && !mtip?.pinned) showMtip(event.currentTarget, false);
                    }}
                    onPointerLeave={(event) => {
                      if (event.pointerType === "mouse") setMtip((cur) => (cur && !cur.pinned ? null : cur));
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (mtip?.pinned) setMtip(null);
                      else showMtip(event.currentTarget, true);
                    }}
                  >
                    {precise ? "Precise method" : "Digital estimate"}
                  </button>
                  {isCam && cam?.two ? (
                    <span className="vt3-ic-gap" />
                  ) : isCam ? (
                    <button
                      type="button"
                      className="vt3-ic"
                      onClick={(event) => {
                        event.stopPropagation();
                        setRetakeNote(null);
                        setRetakeOpen(true);
                      }}
                      aria-label="Retake the photo of your finger"
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M13.5 8a5.5 5.5 0 1 1-1.8-4.1" />
                        <path d="M13.5 2.5v3h-3" />
                      </svg>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="vt3-ic"
                      onClick={(event) => {
                        event.stopPropagation();
                        openMethod(row.id as MethodId, "result");
                      }}
                      aria-label={`Edit ${row.title}`}
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M2.5 13.5l.7-3L10.8 3a1.4 1.4 0 0 1 2 2L5.2 12.7z" />
                        <path d="M9.6 4.2l2.2 2.2" />
                      </svg>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
          {SHOW_FIT_BAR && (
          <div className={`velia-scale ${pins.length ? "has-pins pv" : ""}`} style={{ marginTop: 20, ["--pin-top" as string]: `${34 + 20 * Math.max(0, ...pins.map((pin) => pin.level))}px` }}>
            <div className="ln all" />
            {pins.map((pin, pinIndex) => (
              <div key={`${pinIndex}-${pin.at}`} className={`pin lv ${pin.on ? "on" : ""} ${pin.at < 18 ? "edge-l" : pin.at > 82 ? "edge-r" : ""}`} style={{ left: `${pin.at}%`, ["--lv" as string]: pin.level }}>
                <span>{pin.text}</span>
              </div>
            ))}
            {SCALE_TICKS.map((tick) => {
              const at = axisPos(tick.mm);
              return (
                <div key={tick.label}>
                  <div className="dot" style={{ left: `${at}%` }} />
                  <div className="lb" style={{ left: `${at}%` }}>{tick.label}</div>
                </div>
              );
            })}
          </div>
          )}
        </div>
      </div>
    );
    footer = (
      <div className="velia-f-row">
        <Pill tone="light" back onClick={goBack}>Back</Pill>
        <div className="velia-f-right">
          {!selRow && anyTried && (
            <Pill tone="light" onClick={() => setScreen("kit")}>Sizing kit</Pill>
          )}
          <Pill tone={selSize == null ? "dark" : "light"} disabled={!PICK_CARDS.some((card) => !methodUsed(card.id) && !blocked(card.id))} onClick={() => setScreen("hub")}>Try another method</Pill>
          {selSize != null && (
            <Pill
              onClick={() => {
                finishModal({ kind: "size", us: selSize as AvailableUsSize, camera: cameraSize });
              }}
            >
              Done
            </Pill>
          )}
        </div>
      </div>
    );
  }

  if (screen === "share" && shareMethod) {
    const url = shareCode ? linkUrl(shareCode) : "";
    const what = shareMethod === "ring" ? "a ring you own" : "a paper strip";
    const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
    body = (
      <div className="velia-page">
        <div className="velia-head">
          <h1 className="velia-h1">Continue on your computer</h1>
          <p className="velia-desc">
            Measuring with {what} needs a bigger screen. Open this link on your computer: you measure there and the result appears here at the same time.
          </p>
        </div>
        <div className="vl-box">
          <span className="vl-url">{shareErr ? "We couldn't create the link" : url || "Creating your link…"}</span>
        </div>
        {shareErr && <div className="msg amber">{shareErr}</div>}
        <div className="vl-actions">
          <button type="button" className="vl-btn" disabled={!shareCode} onClick={() => copyShareLink()}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="9" y="9" width="11" height="11" rx="2.5" />
              <path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" />
            </svg>
            Copy link
          </button>
          <button
            type="button"
            className="vl-btn dark"
            disabled={!shareCode}
            onClick={() => {
              if (canShare) navigator.share({ title: "Your Velia sizing link", text: `Measure your finger with ${what}`, url }).catch(() => {});
              else copyShareLink();
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M21 3L10.5 13.5" />
              <path d="M21 3l-6.5 18-4-7.5L3 9.5 21 3z" />
            </svg>
            Send
          </button>
        </div>
        <p className={`vl-status ${shareOpened ? "on" : ""}`} role="status">
          {shareNote ?? (shareOpened ? "Opened on your computer. Waiting for your measurement…" : "Waiting for the link to be opened on your computer…")}
        </p>
      </div>
    );
    footer = null;
  }

  if (screen === "linkdone") {
    const done = readings[0];
    const sizeText = done?.noMatch ? "Not in our sizes" : done?.tooLarge ? "Bigger than our sizes" : done?.belowChart ? "Smaller than our sizes" : done?.us != null ? `US ${done.us}` : "No size";
    body = (
      <div className="velia-page">
        <div className="velia-head">
          <h1 className="velia-h1">Your measurement is saved</h1>
          <p className="velia-desc">The result is already on your phone. You can close this page.</p>
        </div>
        <p className={`vl-done ${done?.us != null && !done.noMatch && !done.tooLarge && !done.belowChart ? "" : "txt"}`}>{sizeText}</p>
        <button
          type="button"
          className="velia-link vl-local"
          onClick={() => {
            if (link?.method === "strip") setStripGuide(true);
            setScreen(calibration ? (link?.method === "strip" ? "strip" : "ring") : "cal");
          }}
        >
          Measure again
        </button>
      </div>
    );
    footer = null;
  }

  if (screen === "kit") {
    body = (
      <div className="velia-page">
        <div className="velia-kit-panel">
          <img src="/velia/kit.png" alt="Velia sizing kit" />
          <h1>Try sizes at home with the sizing kit</h1>
          <p className="velia-desc" style={{ maxWidth: 360 }}>
            Wear each sizer for a few minutes, pick the one that feels comfortable, then order your ring. $20 is deducted from your ring.
          </p>
          <div className="velia-kit-cards">
            <div className="velia-kit-card">
              <b>Your $20 comes back</b>
              <p>A personal code takes the full $20 off your ring.</p>
            </div>
            <div className="velia-kit-card">
              <b>Made to be passed on</b>
              <p>One kit can size many fingers. Give it to a friend when you&apos;re done.</p>
            </div>
          </div>
        </div>
      </div>
    );
    footer = (
      <div className="velia-f-row">
        <Pill tone="light" back onClick={goBack}>Back</Pill>
        <Pill onClick={() => finishModal({ kind: "kit", camera: cameraSize })}>Get the sizing kit · $20</Pill>
      </div>
    );
  }

  // closing the window (X or Done) ends the measurement sessions: a phone still connected sees "session expired"
  const closeModal = () => {
    endAllSessions([ohSession?.id, readJson<{ id?: string }>(modeKey(PAIR_SESSION_KEY, test))?.id]);
    onClose();
  };
  const finishModal: typeof onComplete = (value) => {
    endAllSessions([ohSession?.id, readJson<{ id?: string }>(modeKey(PAIR_SESSION_KEY, test))?.id]);
    onComplete(value);
  };

  // Retake: the QR step opens inside this same popup (same size), not in a second one on top
  const retaking = retakeOpen && !!gender && !!ohSession;
  if (retaking && gender && ohSession) {
    body = (
      <OneHandPair
        key={`retake-${retakeKey}`}
        gender={gender}
        hand={sizeRows(ohSession)?.hand ?? "auto"}
        initialFinger={ohFinger}
        previous={aiText ? { finger: ohFinger, display: aiText, hand: sizeRows(ohSession)?.hand } : undefined}
        onConnectedChange={() => {}}
        onLeave={mobile ? () => setRetakeOpen(false) : undefined}
        onComplete={(done, finger) => applyRetake(done, finger)}
      />
    );
    footer = null;
  }

  return (
    <>
      <VeliaModalShell
        title={title}
        step={retaking ? 1 : stepFor(screen, paired)}
        onClose={retaking ? () => setRetakeOpen(false) : closeModal}
        onBack={retaking ? (mobile ? () => setRetakeOpen(false) : undefined) : screen === "gender" || link ? undefined : goPrev}
        footer={footer}
      >
        {body}
      </VeliaModalShell>
      {calGuide && <CalibrationGuide kind={calGuide} fingerLabel={fingerLabel} onClose={closeCalGuide} />}
      {stripGuide && (
        <div className="velia-scrim" style={{ zIndex: 80 }} role="presentation" onClick={() => setStripGuide(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="strip-guide-title"
            className="velia-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="velia-m-head">
              <h2 id="strip-guide-title">Find your size</h2>
              <button type="button" className="velia-m-close" aria-label="Close" onClick={() => setStripGuide(false)}>
                <img src="/velia/icon-close.svg" alt="" />
              </button>
            </div>
            <div className="velia-progress" aria-hidden>
              <i className="on" />
              <i className="on" />
              <i className="on" />
            </div>
            <div className="velia-m-body">
              <div className="velia-guide">
                <div className="velia-head">
                  <h1 className="velia-h1">How to use a paper strip</h1>
                  <p className="velia-desc">
                    You&apos;ll need a strip of paper, scissors and a pen.
                  </p>
                </div>
                <img className="cg-gif" src="/velia/guide/paper-strip.gif?v=1" alt="Cut a strip of paper, wrap it around your finger, mark where the ends overlap, then lay it on the on-screen ruler and move the blue line to the second mark." />
                <ol className="velia-guide-steps">
                  {STRIP_STEPS.map(([stepTitle, text], index) => (
                    <li key={stepTitle}>
                      <span className="n">{index + 1}</span>
                      <p>
                        <strong>{stepTitle.replace("your finger", `your ${fingerLabel}`)}.</strong> <span>{text}</span>
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="velia-m-foot" aria-hidden />
            <div className="velia-f-row">
              <Pill tone="light" back onClick={() => setStripGuide(false)}>Back</Pill>
              <Pill
                onClick={() => {
                  setStripGuide(false);
                  setPending("strip");
                  setScreen(calibration ? "strip" : "cal");
                }}
              >
                Measure my strip
              </Pill>
            </div>
          </div>
        </div>
      )}
      {mtip && typeof document !== "undefined" &&
        createPortal(
          (() => {
            const W = Math.min(300, window.innerWidth - 24);
            const left = Math.max(12, Math.min(mtip.cx - W / 2, window.innerWidth - W - 12));
            const above = mtip.top > 210;
            const style: React.CSSProperties = above
              ? { left, width: W, bottom: window.innerHeight - mtip.top + 10 }
              : { left, width: W, top: mtip.bottom + 10 };
            const tail = Math.max(18, Math.min(mtip.cx - left, W - 18));
            return (
              <div className={`vt3-mtip ${above ? "" : "below"}`} role="tooltip" style={style}>
                <p><b>Precise methods</b><span>Jeweler size, a ring sizing kit.</span></p>
                <p><b>Digital estimates</b><span>Camera, paper strip, a ring I own.</span></p>
                <p className="vt3-mtip-note">We recommend the size most methods agree on. Precise methods count more.</p>
                <i className="vt3-mtip-tail" style={{ left: tail }} />
              </div>
            );
          })(),
          document.body,
        )}
      {infoOpen && (
        <div className="velia-retake" role="dialog" aria-modal="true" aria-label="How to be accurate" onClick={() => setInfoOpen(false)}>
          <div className="velia-retake-card velia-info" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="velia-retake-x" aria-label="Close" onClick={() => setInfoOpen(false)}>
              ×
            </button>
            <h2>How Velia stays accurate</h2>
            <p>The same care goes into your size. To be sure of it, add another method.</p>
            <ol>
              {WHY_VELIA.map(([head, body]) => (
                <li key={head}>
                  <b>{head}</b>
                  <span>{body}</span>
                </li>
              ))}
            </ol>
            <a className="velia-info-more" href={WHY_VELIA_URL} target="_blank" rel="noopener noreferrer">
              More information
            </a>
            <button type="button" className="velia-info-ok" onClick={() => setInfoOpen(false)}>
              Got it
            </button>
          </div>
        </div>
      )}
      {retakeNote && !retakeOpen && (
        <div className="velia-toast" role="status">
          {retakeNote}
        </div>
      )}
    </>
  );
}
