"use client";

import { useEffect, useState } from "react";
import type { FingerKey, HandSide } from "@/lib/onehand/engine";

/**
 * One photo per hand and finger (public/velia/hands/L_1..5, R_1..5: 1 thumb, 2 index, 3 middle, 4 ring, 5 little).
 * The photos share one identical hand (only the ring moves), so switching finger is a short cross-fade and only the ring appears to change.
 */
const NUMBER: Record<FingerKey, number> = { thumb: 1, index: 2, middle: 3, ring: 4, little: 5 };
export const handPhotoSrc = (hand: HandSide, finger: FingerKey) => `/velia/hands/${hand === "left" ? "L" : "R"}_${NUMBER[finger]}.webp`;

export function HandPhoto({ hand, finger }: { hand: HandSide; finger: FingerKey }) {
  const src = handPhotoSrc(hand, finger);
  // previous + current photo, updated during render so the photo underneath is never one step behind
  const [pair, setPair] = useState({ prev: src, cur: src });
  if (pair.cur !== src) setPair({ prev: pair.cur, cur: src });
  // Load the other fingers' photos in advance so the fade never waits for the network.
  useEffect(() => {
    (Object.keys(NUMBER) as FingerKey[]).forEach((f) => {
      const img = new Image();
      img.src = handPhotoSrc(hand, f);
    });
  }, [hand]);

  // Each photo keeps its own <img> (keyed by file), so the one that was on top simply stays mounted underneath:
  // no re-decode, no flash, and only the new photo fades in over it.
  const layers = pair.prev === pair.cur ? [pair.cur] : [pair.prev, pair.cur];
  return (
    <div className="oh-hand-photo-wrap">
      {layers.map((file) => {
        const top = file === pair.cur;
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={file}
            className={`oh-hand-photo${top ? " fade-in" : ""}`}
            src={file}
            alt={top ? `Ring on the ${finger} finger, ${hand} hand` : ""}
            aria-hidden={top ? undefined : true}
            draggable={false}
          />
        );
      })}
    </div>
  );
}
