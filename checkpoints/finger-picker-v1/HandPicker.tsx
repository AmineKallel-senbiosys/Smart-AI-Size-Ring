"use client";

import "./where.css";
import type { FingerKey, Gender, HandSide } from "@/lib/onehand/engine";
import { FINGER_LABEL } from "@/lib/onehand/engine";

export type WearTarget = { hand: HandSide; finger: FingerKey };

const HANDS: HandSide[] = ["left", "right"];
const ORDER: FingerKey[] = ["little", "ring", "middle", "index", "thumb"];

/** Tap areas on each photo, in % of the photo: [left, top, width, height]. Files: public/velia/hands/{F|M}_{L|R}.webp (back of the hand, 4:5). */
const SPOTS: Record<string, Record<FingerKey, [number, number, number, number]>> = {"F_R": {"index": [34.1, 6.7, 13.4, 36.6], "middle": [48.3, 1.6, 11.5, 41.7], "ring": [61.9, 7.6, 10.8, 35.6], "little": [76.2, 20.0, 12.0, 23.3], "thumb": [12.1, 35.0, 21.9, 29.5]}, "F_L": {"little": [11.5, 20.6, 11.2, 22.7], "ring": [27.1, 7.6, 10.8, 35.6], "middle": [40.0, 1.1, 12.2, 42.2], "index": [53.0, 6.4, 13.8, 36.9], "thumb": [66.7, 35.4, 21.9, 29.5]}, "M_R": {"index": [35.1, 8.8, 14.9, 34.4], "middle": [51.3, 1.7, 12.2, 41.5], "ring": [65.4, 7.9, 10.8, 35.4], "little": [79.6, 20.4, 12.1, 22.8], "thumb": [8.5, 39.7, 21.9, 29.5]}, "M_L": {"little": [9.0, 20.6, 11.2, 22.7], "ring": [24.4, 7.6, 10.8, 35.7], "middle": [37.6, 1.9, 12.0, 41.3], "index": [51.5, 8.5, 14.3, 34.8], "thumb": [69.2, 40.9, 21.9, 29.5]}};

function HandArt({ hand, gender, value, onPick }: { hand: HandSide; gender: Gender; value: FingerKey | null; onPick: (f: FingerKey) => void }) {
  const key = `${gender === "male" ? "M" : "F"}_${hand === "left" ? "L" : "R"}`;
  return (
    <div className="hp-photo" role="group" aria-label={`${hand === "left" ? "Left" : "Right"} hand`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/velia/hands/${key}.webp`} alt="" className="hp-img" draggable={false} />
      {ORDER.map((f) => {
        const [x, y, w, h] = SPOTS[key][f];
        return (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={value === f}
            aria-label={`${hand === "left" ? "Left" : "Right"} hand, ${FINGER_LABEL[f]}`}
            className={`hp-spot ${value === f ? "on" : ""}`}
            style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}
            onClick={() => onPick(f)}
          />
        );
      })}
    </div>
  );
}

/** Two hands side by side. Tapping a finger chooses both the hand to measure and the finger to wear the Velia on. */
export function HandPicker({ value, gender, onChange }: { value: WearTarget | null; gender?: Gender | null; onChange: (target: WearTarget) => void }) {
  return (
    <div className="hp" role="radiogroup" aria-label="Finger to wear your Velia on">
      {HANDS.map((hand) => (
        <div key={hand} className={`hp-hand ${value?.hand === hand ? "active" : ""}`}>
          <HandArt hand={hand} gender={gender ?? "female"} value={value?.hand === hand ? value.finger : null} onPick={(finger) => onChange({ hand, finger })} />
          <p className="hp-cap">{hand === "left" ? "Left hand" : "Right hand"}</p>
        </div>
      ))}
    </div>
  );
}
