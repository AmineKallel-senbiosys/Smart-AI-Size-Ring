"use client";

import { useEffect, useRef, useState } from "react";
import type { FingerKey, HandSide } from "@/lib/onehand/engine";

/**
 * One photo per hand and finger (public/velia/hands/L_1..5, R_1..5: 1 thumb, 2 index, 3 middle, 4 ring, 5 little).
 * The photos are aligned, so switching finger is a short cross-fade and the hand never jumps.
 */
const NUMBER: Record<FingerKey, number> = { thumb: 1, index: 2, middle: 3, ring: 4, little: 5 };
export const handPhotoSrc = (hand: HandSide, finger: FingerKey) => `/velia/hands/${hand === "left" ? "L" : "R"}_${NUMBER[finger]}.webp`;

export function HandPhoto({ hand, finger }: { hand: HandSide; finger: FingerKey }) {
  const src = handPhotoSrc(hand, finger);
  const [under, setUnder] = useState(src);
  const current = useRef(src);
  useEffect(() => {
    if (current.current !== src) {
      setUnder(current.current);
      current.current = src;
    }
  }, [src]);

  return (
    <div className="oh-hand-photo-wrap">
      {/* the previous photo stays underneath; the chosen one fades in on top of it */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="oh-hand-photo" src={under} alt="" aria-hidden />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={src} className="oh-hand-photo fade-in" src={src} alt={`Ring on the ${finger} finger, ${hand} hand`} />
    </div>
  );
}
