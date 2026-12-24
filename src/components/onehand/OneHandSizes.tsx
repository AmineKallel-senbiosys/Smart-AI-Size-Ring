"use client";

import { HandPhoto } from "@/components/onehand/HandPhoto";
import { sizeRows, type FingerKey, type HandSide, type OneHandSession } from "@/lib/onehand/engine";

const RETAKE_TEXT = {
  waiting: "Opening the camera on your phone…",
  connected: "Phone connected. Take the new photo now.",
  measuring: "Measuring your finger…",
} as const;

/** Desktop "Recommended size" step: hand picture on the left, one row per finger on the right. */
export function OneHandSizes({
  session,
  selected,
  onSelect,
  wish,
  onRetake,
  onRetakeHere,
  retaking = null,
  retakeStage = "waiting",
  onCancelRetake,
  test = false,
}: {
  session: OneHandSession;
  /** /test: this is the last step, so do not point to the other methods */
  test?: boolean;
  /** null: nothing chosen yet (the customer picks the finger) */
  selected: FingerKey | null;
  onSelect: (finger: FingerKey) => void;
  /** the hand and finger the customer originally wanted to wear their Velia on */
  wish?: { hand: HandSide; finger: FingerKey } | null;
  /** take a new photo: goes back to choosing gender, hand and finger, then the QR code */
  onRetake?: () => void;
  /** new photo of this finger on the paired phone: its camera opens at once, no QR code */
  onRetakeHere?: (finger: FingerKey) => void;
  /** the finger being retaken right now (we are waiting for the phone) */
  retaking?: FingerKey | null;
  /** waiting: asking the phone · connected: its camera is open · measuring: the photo is being measured */
  retakeStage?: "waiting" | "connected" | "measuring";
  onCancelRetake?: () => void;
}) {
  const view = sizeRows(session);
  if (!view) return null;
  const wishRow = wish ? view.rows.find((row) => row.finger === wish.finger) : undefined;
  const wishFits = wishRow?.size != null;
  const best = view.rows.find((row) => row.bestFit && row.finger !== wish?.finger) ?? view.rows.find((row) => row.size != null && row.finger !== "thumb" && row.finger !== wish?.finger);
  const wishName = wishRow ? wishRow.label.toLowerCase() : "";
  const showBest = (row: (typeof view.rows)[number]) => row.bestFit && !row.between;
  const selRow = view.rows.find((row) => row.finger === selected);
  const selNoSize = selRow != null && selRow.size == null;
  const lowerLabel = (f: FingerKey) => view.rows.find((r) => r.finger === f)?.label.toLowerCase() ?? f;

  return (
    <div className="oh-sizes">
      <div className="oh-hand">
        <HandPhoto hand={view.hand} finger={selected} />
      </div>
      <div className="oh-list">
        <h1 className="velia-h1">Your first estimates</h1>
        <p className="oh-hand-tag">{view.hand === "left" ? "Left" : "Right"} hand</p>
        {!selNoSize && wishRow && !wishFits && (
          <div className="oh-advice" role="status">
            <h2>
              Your {view.hand} {wishName} is outside our sizes
            </h2>
            <p>{wishRow.note} Your Velia can sit beautifully on another finger.</p>
            <div className="oh-advice-actions">
              {best && (
                <button type="button" className="primary" onClick={() => onSelect(best.finger)}>
                  Wear it on your {lowerLabel(best.finger)} · US {best.display}
                </button>
              )}
              {onRetake && (
                <button type="button" onClick={onRetake}>
                  Try your other hand
                </button>
              )}
            </div>
          </div>
        )}
        {wishRow && wishFits && wish && wish.hand !== view.hand && (
          <div className="oh-advice good" role="status">
            <h2>
              Good news: your {view.hand} {wishName} fits
            </h2>
            <p>Your Velia will fit comfortably in US {wishRow.display}.</p>
          </div>
        )}
        <p className="oh-pick-cap">Select the finger you’ll wear your Velia on</p>
        <div className="oh-rows" role="radiogroup" aria-label="Finger">
          {view.rows.map((row) => {
            const on = row.finger === selected;
            return (
              <button
                key={row.finger}
                type="button"
                role="radio"
                aria-checked={on}
                className={`oh-row ${on ? "on" : ""} ${row.size == null ? "nosize" : ""}`}
                onClick={() => onSelect(row.finger)}
              >
                <span className={`oh-size ${row.between ? "two" : ""}`}>{row.display}</span>
                {showBest(row) && <em className="oh-best">Best fit</em>}
                {row.size == null && !row.outOfRange && onRetakeHere && (
                  <span
                    role="button"
                    tabIndex={0}
                    className={`oh-retake-pill ${retaking === row.finger ? "live" : ""}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (retaking === row.finger) onCancelRetake?.();
                      else onRetakeHere(row.finger);
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (retaking === row.finger) onCancelRetake?.();
                      else onRetakeHere(row.finger);
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.4a1 1 0 0 0 .8-.4l.9-1.2a1 1 0 0 1 .8-.4h3.2a1 1 0 0 1 .8.4l.9 1.2a1 1 0 0 0 .8.4h1.4A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                      <circle cx="12" cy="12.5" r="3.2" stroke="currentColor" strokeWidth="1.8" />
                    </svg>
                    {retaking === row.finger ? "Cancel" : "Retake photo"}
                  </span>
                )}
                <span className={`velia-radio ${on ? "on" : ""}`} aria-hidden />
                <span className="oh-finger">{row.label}</span>
                <span className={`oh-note ${row.outOfRange ? "warn" : ""}`}>{retaking === row.finger ? RETAKE_TEXT[retakeStage] : row.note}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
