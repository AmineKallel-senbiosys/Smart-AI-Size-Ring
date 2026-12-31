"use client";

import type { Gender } from "@/lib/onehand/engine";

const GENDERS: { id: Gender; label: string }[] = [
  { id: "female", label: "Female" },
  { id: "male", label: "Male" },
];

/** One question: gender (tunes the measurement). The hand is detected from the photo, so it is not asked. */
export function GenderStep({ gender, onGender }: { gender: Gender | null; onGender: (gender: Gender) => void }) {
  return (
    <div className="velia-page">
      <div className="velia-head">
        <h1 className="velia-h1">What was your sex assigned at birth?</h1>
        <p className="velia-desc">
          We use it to read your hand photo more accurately.
        </p>
      </div>
      <div className="velia-opts oh-gender" role="radiogroup" aria-label="Gender">
        {GENDERS.map((item) => {
          const on = gender === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={`velia-opt ${on ? "on" : ""}`}
              onClick={() => onGender(item.id)}
            >
              <span className={`velia-radio ${on ? "on" : ""}`} aria-hidden />
              <span style={{ flex: 1 }}>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
