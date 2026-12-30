"use client";

import { useEffect, useRef, useState } from "react";
import "./guide.css";
import { PhoneFlow } from "@/components/onehand/PhoneFlow";
import { QrCode } from "@/components/onehand/QrCode";
import { useIsMobile } from "@/lib/onehand/device";
import { PAIR_SESSION_KEY, modeKey, readJson, writeJson } from "@/lib/onehand/resume";
import { createSession, getSession, type FingerKey, type Gender, type HandSide, type OneHandSession } from "@/lib/onehand/engine";

const ACTIVE_MS = 16000;

const PHASE_TEXT: Record<string, string> = {
  guide: "Follow the steps on your phone.",
  camera: "Take the photo on your phone.",
  processing: "Measuring your fingers…",
};

/**
 * Desktop: creates the measurement session, shows its QR code, then
 * "Phone connected" as soon as the phone opens the link. Calls onComplete
 * when the phone has finished measuring.
 */
export function OneHandPair({
  test = false,
  gender,
  hand,
  onConnectedChange,
  onComplete,
  resume = false,
  reopenId,
  initialFinger,
  onRestart,
  previous,
  onLeave,
}: {
  /** /test: the phone stops at Recommended size */
  test?: boolean;
  gender: Gender;
  /** "auto": no hand chosen, the photo tells which hand it is */
  hand: HandSide | "auto";
  onConnectedChange: (connected: boolean) => void;
  onComplete: (session: OneHandSession, finger?: FingerKey) => void;
  /** after a page reload: keep the same QR session instead of creating a new one */
  resume?: boolean;
  /** phone: coming back from the methods page, open the finished measurement again instead of a new session */
  reopenId?: string;
  initialFinger?: FingerKey;
  /** phone: leaving the reopened sizes page, start again with a new session */
  onRestart?: () => void;
  /** a retake: the finger and size shown before (the phone compares it with the new photo) */
  previous?: { finger: FingerKey; display: string; hand?: HandSide };
  /** phone: when given, the phone steps open straight away (no "Let's find your perfect size" page) and this is called when the customer goes back */
  onLeave?: () => void;
}) {
  const [session, setSession] = useState<OneHandSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  // the session ran out (20 minutes, or the service restarted): a new QR code is shown with this note
  const [expiredNote, setExpiredNote] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const mobile = useIsMobile();
  // on a phone the customer can measure right here, without scanning a QR code
  const [phoneOpen, setPhoneOpen] = useState(Boolean(reopenId));
  const localRef = useRef(Boolean(reopenId));
  const started = useRef(false);
  const doneRef = useRef(false);
  // after a reload: wait for the saved session instead of flashing the QR code
  const [restoring, setRestoring] = useState(resume && !reopenId);

  /** what the session says right now (also used once when a saved session is picked up again) */
  const applyStatus = (next: OneHandSession) => {
    const live = !!next.activity && Date.now() - next.activity.at < ACTIVE_MS;
    if (live || next.processing || next.complete) {
      setConnected(true);
      setExpiredNote(false);
    }
    setPhase(next.processing ? "processing" : live ? next.activity!.phase : null);
    if (next.error) setError(next.error);
    if (next.complete && !doneRef.current && !localRef.current) {
      doneRef.current = true;
      onComplete(next);
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const make = () =>
      createSession(hand, gender)
        .then((created) => {
          writeJson(modeKey(PAIR_SESSION_KEY, test), { id: created.id, hand, gender });
          setSession(created);
        })
        .catch((e: Error) => setError(e.message))
        .finally(() => setRestoring(false));
    if (reopenId) {
      getSession(reopenId).then(setSession).catch(make);
      return;
    }
    const saved = resume ? readJson<{ id: string; hand: HandSide | "auto"; gender: Gender; local?: boolean }>(modeKey(PAIR_SESSION_KEY, test)) : null;
    if (saved && saved.hand === hand && saved.gender === gender) {
      getSession(saved.id)
        .then((s) => {
          if (saved.local) {
            // this phone was measuring itself: go back to the phone steps
            localRef.current = true;
            setPhoneOpen(true);
          }
          setSession(s);
          applyStatus(s);
          setRestoring(false);
        })
        .catch(make);
    } else {
      make();
    }
  }, [hand, gender, resume]);

  const id = session?.id ?? reopenId;
  // the measurement service forgets its sessions when it restarts: give the customer a new one right away (before a photo is taken) instead of failing later with "session expired"
  const renewing = useRef(false);
  const renew = () => {
    if (renewing.current) return;
    // this device is measuring itself: the phone steps show "Session expired" on their own
    if (localRef.current || phoneOpen) return;
    renewing.current = true;
    createSession(hand, gender)
      .then((created) => {
        writeJson(modeKey(PAIR_SESSION_KEY, test), { id: created.id, hand, gender, ...(localRef.current ? { local: true } : {}) });
        setError(null);
        // back to the QR code: the phone that was connected to the old session is not connected any more
        setConnected(false);
        setPhase(null);
        doneRef.current = false;
        setExpiredNote(true);
        setSession(created);
      })
      .catch(() => {})
      .finally(() => {
        renewing.current = false;
      });
  };
  useEffect(() => {
    if (!id) return;
    let stopped = false;
    const poll = () =>
      getSession(id)
        .then((next) => {
          if (!stopped) applyStatus(next);
        })
        .catch((e: Error) => {
          // not after the window was closed: that is why the session is gone
          if (!stopped && /expired/i.test(e.message)) renew();
        });
    const timer = setInterval(poll, 1500);
    // coming back to the page (phone unlocked, tab reopened): check at once
    const visible = () => {
      if (document.visibilityState === "visible") poll();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [id, onComplete]);

  useEffect(() => onConnectedChange(connected), [connected, onConnectedChange]);

  // phone: no start page, go straight to the photo steps as soon as the session is ready
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!onLeave || !mobile || !id || phoneOpen || connected || restoring || error || autoStarted.current) return;
    autoStarted.current = true;
    localRef.current = true;
    writeJson(modeKey(PAIR_SESSION_KEY, test), { id, hand, gender, local: true });
    setPhoneOpen(true);
  }, [onLeave, mobile, id, phoneOpen, connected, restoring, error]);

  if (restoring) {
    return (
      <div className="oh-center">
        <div className="oh-spin" role="status" aria-label="Loading" />
      </div>
    );
  }

  if (phoneOpen && id) {
    return (
      <PhoneFlow
        test={test}
        sessionId={id}
        initialFinger={initialFinger}
        previous={previous}
        onExit={() => {
          if (reopenId) {
            onRestart?.();
            return;
          }
          localRef.current = false;
          if (id) writeJson(modeKey(PAIR_SESSION_KEY, test), { id, hand, gender });
          if (onLeave) {
            onLeave();
            return;
          }
          setPhoneOpen(false);
        }}
        onDone={(done, finger) => {
          doneRef.current = true;
          onComplete(done, finger);
        }}
      />
    );
  }

  if (error && !session) {
    return (
      <div className="oh-center">
        <h1 className="velia-h1 oh-title">We couldn&apos;t start</h1>
        <p className="velia-desc oh-sub">{error}</p>
      </div>
    );
  }

  if (connected) {
    return (
      <div className="oh-center oh-connected">
        <h1 className="velia-h1 oh-title">Phone connected</h1>
        <p className="velia-desc oh-sub">{(phase && PHASE_TEXT[phase]) || "Follow the steps on your phone."}</p>
        {phase === "processing" && <div className="oh-spin" role="status" aria-label="Measuring" />}
        {error && <div className="msg amber oh-msg">{error}</div>}
      </div>
    );
  }

  if (mobile && onLeave) {
    return (
      <div className="oh-center">
        {error ? <div className="msg amber oh-msg">{error}</div> : <div className="oh-spin" role="status" aria-label="Loading" />}
      </div>
    );
  }

  if (mobile) {
    return (
      <div className="oh-center">
        <h1 className="velia-h1 oh-title">Let&apos;s find your perfect size</h1>
        <p className="velia-desc oh-sub">
          Take a photo of your hand and a card with this phone.
          <br />
          It takes less than 2 minutes.
        </p>
        <div className="oh-guide-mobile">
          <button
            type="button"
            className="oh-guide-btn"
            disabled={!id}
            onClick={() => {
              localRef.current = true;
              if (id) writeJson(modeKey(PAIR_SESSION_KEY, test), { id, hand, gender, local: true });
              setPhoneOpen(true);
            }}
          >
            {id ? "Continue on this phone" : "Getting ready…"}
          </button>
        </div>
        {error && <div className="msg amber oh-msg">{error}</div>}
      </div>
    );
  }

  const base = (process.env.NEXT_PUBLIC_PUBLIC_URL || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/$/, "");
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(base);
  const url = id ? `${base}/m?s=${id}${test ? "&t=1" : ""}${previous ? `&f=${previous.finger}&p=${encodeURIComponent(previous.display)}${previous.hand ? `&h=${previous.hand}` : ""}` : ""}` : "";

  return (
    <div className="oh-center">
      <h1 className="velia-h1 oh-title">Let&apos;s find your perfect size</h1>
      <p className="velia-desc oh-sub">
        Find your perfect size for this ring with our AI Virtual Sizer.
        <br />
        Scan the QR and follow the steps, it takes less than 2 minutes.
      </p>
      {expiredNote && <div className="msg amber oh-msg">Your session expired. Scan the new QR code to start again.</div>}
      {url ? <QrCode value={url} /> : <div className="oh-qr oh-qr-wait" aria-busy="true" />}
      {local && (
        <div className="msg amber oh-msg">
          This address only works on this computer. Open the site through its public https address (or set NEXT_PUBLIC_PUBLIC_URL) so the QR code opens on your phone.
        </div>
      )}
    </div>
  );
}
