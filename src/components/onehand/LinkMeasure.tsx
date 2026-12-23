"use client";

import { useEffect, useState } from "react";
import { SizingModal } from "@/components/velia/SizingModal";
import { getLink, putLink, type LinkState } from "@/lib/onehand/link";

/** Computer side of a short link: opens the ring / paper-strip method of the phone's session. */
export function LinkMeasure({ code }: { code: string }) {
  const [state, setState] = useState<LinkState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) {
      setError("This link is not valid.");
      return;
    }
    let alive = true;
    getLink(code)
      .then((next) => {
        if (!alive) return;
        setState(next);
        putLink(code, { opened: true }).catch(() => {});
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [code]);

  if (error) {
    return (
      <div className="oh-center" style={{ minHeight: "100vh", justifyContent: "center", padding: 24 }}>
        <h1 className="velia-h1 oh-title">We couldn&apos;t open this link</h1>
        <p className="velia-desc oh-sub">{error}</p>
      </div>
    );
  }
  if (!state) return <div className="oh-center" style={{ minHeight: "100vh", justifyContent: "center" }}><div className="oh-spinner" role="status" aria-label="Loading" /></div>;
  return <SizingModal link={{ code, method: state.method, finger: state.finger }} onClose={() => {}} onComplete={() => {}} />;
}
