"use client";

import { Pill } from "./VeliaModalShell";

export type CalGuideKind = "card" | "ring" | "strip";

const CAPTIONS: Record<CalGuideKind, [string, string, string]> = {
  card: ["Too small", "Too big", "Just right"],
  ring: ["Too small", "Too big", "Just right"],
  strip: ["First line on 0", "Move the blue line to the second line", "That is your length"],
};
const LABELS: Record<CalGuideKind, string> = {
  card: "A bank card held against the screen. The outline is first too small, then too big, then resized to match the card.",
  ring: "A ring laid on the screen. The circle is first too small, then too big, then resized to the ring's inner edge.",
  strip: "A long paper strip with two lines, laid on the ruler with its first line on 0, and the blue line moved to the second line.",
};

/** Small animated line drawing: the object is laid on the screen, then the outline is shown too small, too big and finally right. */
function Drawing({ kind }: { kind: CalGuideKind }) {
  const captions = CAPTIONS[kind];
  const ticks = Array.from({ length: 41 }, (_, i) => i);
  return (
    <svg className={`cg-svg cg-${kind}`} viewBox="0 0 520 260" role="img" aria-label={LABELS[kind]}>
      {/* laptop */}
      <rect x="86" y="18" width="348" height="196" rx="16" fill="#fff" stroke="#111" strokeWidth="2.5" />
      <rect x="52" y="214" width="416" height="12" rx="6" fill="#111" />
      {/* what is happening now */}
      {captions.map((text, i) => (
        <text key={text} className={`cg-cap cg-c${i + 1}`} x="260" y="46" textAnchor="middle">
          {text}
        </text>
      ))}
      {kind === "card" && (
        <>
          <g className="cg-object">
            <rect x="190" y="70" width="140" height="88" rx="9" fill="#d3ab52" stroke="#a98532" strokeWidth="1.5" />
            <rect x="190" y="88" width="140" height="14" fill="#a98532" opacity=".55" />
            <rect x="204" y="114" width="26" height="20" rx="4" fill="#f1d98f" stroke="#a98532" strokeWidth="1" />
            <rect x="204" y="142" width="62" height="5" rx="2.5" fill="#a98532" opacity=".6" />
            <circle cx="298" cy="140" r="9" fill="#d94b3d" opacity=".9" />
            <circle cx="310" cy="140" r="9" fill="#f2a33a" opacity=".9" />
          </g>
          <rect className="cg-outline cg-size" x="190" y="70" width="140" height="88" rx="9" />
        </>
      )}
      {kind === "ring" && (
        <>
          <g className="cg-object">
            <circle cx="260" cy="110" r="42" fill="none" stroke="#c9a24a" strokeWidth="11" />
            <circle cx="260" cy="110" r="47.5" fill="none" stroke="#8a6d22" strokeWidth="1.5" />
            <circle cx="260" cy="110" r="36.5" fill="none" stroke="#8a6d22" strokeWidth="1.5" />
          </g>
          <circle className="cg-outline cg-size" cx="260" cy="110" r="36" />
        </>
      )}
      {kind === "strip" && (
        <>
          {/* ruler */}
          <rect x="110" y="122" width="300" height="42" rx="6" fill="#f6f6f6" stroke="#dcdcdc" />
          {ticks.map((i) => (
            <line key={i} x1={120 + i * 7} x2={120 + i * 7} y1="122" y2={i % 5 === 0 ? 142 : 133} stroke="#6b6b6b" strokeWidth={i % 5 === 0 ? 1.4 : 1} />
          ))}
          <text x="120" y="158" textAnchor="middle" fontSize="10" fill="#6b6b6b">0</text>
          <text x="260" y="158" textAnchor="middle" fontSize="10" fill="#6b6b6b">50</text>
          <text x="400" y="158" textAnchor="middle" fontSize="10" fill="#6b6b6b">100</text>
          {/* longer strip with two lines: the start line sits on 0, the second one is your mark */}
          <g className="cg-object">
            <rect x="112" y="92" width="268" height="26" fill="#fff" stroke="#c9c9c9" strokeWidth="1.5" />
            <line x1="120" x2="120" y1="86" y2="124" stroke="#6b3fd6" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="278" x2="278" y1="86" y2="124" stroke="#6b3fd6" strokeWidth="2.4" strokeLinecap="round" />
          </g>
          <line className="cg-line" x1="120" x2="120" y1="76" y2="172" stroke="#2f6bff" strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}
      {/* slider that resizes the outline / moves the line */}
      <g>
        <circle cx="146" cy="192" r="9" fill="#efefef" />
        <rect x="141" y="191" width="10" height="2" rx="1" fill="#111" />
        <circle cx="374" cy="192" r="9" fill="#efefef" />
        <rect x="369" y="191" width="10" height="2" rx="1" fill="#111" />
        <rect x="166" y="191" width="188" height="2.5" rx="1.25" fill="#111" />
        <circle className="cg-knob" cx={kind === "strip" ? 176 : 260} cy="192" r="7.5" fill="#fff" stroke="#111" strokeWidth="4" />
      </g>
      <g className="cg-check">
        <circle cx="404" cy="48" r="14" fill="#18a957" />
        <path d="M397.5 48.5l4.6 4.6 8.4-9.4" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** The four steps of the paper-strip method as one looping drawing: cut, wrap, mark, measure. */
export function StripHowTo() {
  const ticks = Array.from({ length: 38 }, (_, i) => i);
  const outline = "#c58f6d";
  const finger = (
    <>
      <path
        d="M221 214C225 192 230 172 231 150L231 64Q231 26 260 26Q289 26 289 64L289 150C290 172 295 192 299 214Z"
        fill="url(#cs-skin)"
        stroke={outline}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M243 40Q260 32 277 40L277 64Q277 74 260 74Q243 74 243 64Z" fill="#fbe6d8" stroke={outline} strokeWidth="1.4" />
      <path d="M248 46Q256 41 266 43" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" opacity=".85" />
      <path d="M243 104q17 6 34 0M247 110q13 4 26 0M246 186q14 5 28 0" fill="none" stroke={outline} strokeWidth="1.4" strokeLinecap="round" opacity=".55" />
    </>
  );
  // the strip once it is wrapped: it goes round the finger, the loose end lies on top (the overlap)
  const wrapped = (
    <>
      <path d="M229 132Q260 144 291 132L291 160Q260 172 229 160Z" fill="#fff" stroke="#b0b0b0" strokeWidth="1.6" />
      <path className="cs-flap" transform="translate(0 6) rotate(2.5 277 150)" d="M259 136Q285 143 340 134L340 162Q285 170 259 163Z" fill="#fff" stroke="#8f8f8f" strokeWidth="1.8" />
    </>
  );
  return (
    <svg className="cg-svg cs" viewBox="0 0 520 260" role="img" aria-label="Four steps: cut a thin paper strip, wrap it around your finger so the end overlaps, draw a line across both layers of paper, then lay the strip flat and measure between the lines.">
      <defs>
        <linearGradient id="cs-skin" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#dca983" />
          <stop offset=".35" stopColor="#f3cdb1" />
          <stop offset=".65" stopColor="#f0c6a8" />
          <stop offset="1" stopColor="#d9a47d" />
        </linearGradient>
      </defs>
      {/* 1 cut */}
      <g className="cs-s cs-s1">
        <rect x="60" y="62" width="400" height="140" rx="4" fill="#fff" stroke="#d0d0d0" strokeWidth="1.6" />
        <line x1="60" x2="460" y1="110" y2="110" stroke="#8a8a8a" strokeWidth="1.6" strokeDasharray="6 5" />
        <line x1="60" x2="460" y1="150" y2="150" stroke="#8a8a8a" strokeWidth="1.6" strokeDasharray="6 5" />
        <rect className="cs-cut" x="60" y="110" width="400" height="40" fill="#fff" stroke="#9a9a9a" strokeWidth="1.8" />
        <g className="cs-scissors">
          <circle cx="52" cy="100" r="8" fill="none" stroke="#111" strokeWidth="2.4" />
          <circle cx="52" cy="120" r="8" fill="none" stroke="#111" strokeWidth="2.4" />
          <path d="M58 104l30 8m-30 4l30-8" stroke="#111" strokeWidth="2.6" strokeLinecap="round" />
        </g>
      </g>
      {/* 2 wrap: the strip lies across the finger, then turns all the way round it */}
      <g className="cs-s cs-s2">
        {finger}
        <g className="cs-flat">
          <rect x="40" y="132" width="440" height="28" fill="#fff" stroke="#b0b0b0" strokeWidth="1.6" />
        </g>
        <ellipse className="cs-turn" cx="260" cy="146" rx="52" ry="20" fill="none" stroke="#2f6bff" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="7 7" />
        <g className="cs-wrapped">{wrapped}</g>
      </g>
      {/* 3 mark: one line across the whole width of the paper, over both layers */}
      <g className="cs-s cs-s3">
        {finger}
        {wrapped}
        <path className="cs-ink" d="M283 137L283 171" stroke="#6b3fd6" strokeWidth="3" strokeLinecap="round" />
        <g className="cs-pen">
          <g transform="rotate(68)">
            <rect x="-7" y="-80" width="14" height="66" rx="4" fill="#7a4fe0" />
            <rect x="-7" y="-80" width="14" height="12" rx="4" fill="#4a2aa8" />
            <path d="M-7 -14H7L0 0Z" fill="#e8d9c4" stroke="#6b3fd6" strokeWidth="1" />
          </g>
        </g>
      </g>
      {/* 4 measure */}
      <g className="cs-s cs-s4">
        <rect x="150" y="82" width="300" height="26" fill="#fff" stroke="#c9c9c9" strokeWidth="1.5" />
        <line x1="160" x2="160" y1="76" y2="114" stroke="#6b3fd6" strokeWidth="2.4" strokeLinecap="round" />
        <line x1="338" x2="338" y1="76" y2="114" stroke="#6b3fd6" strokeWidth="2.4" strokeLinecap="round" />
        <rect x="140" y="130" width="320" height="42" rx="6" fill="#f6f6f6" stroke="#dcdcdc" />
        {ticks.map((i) => (
          <line key={i} x1={160 + i * 8} x2={160 + i * 8} y1="130" y2={i % 5 === 0 ? 150 : 141} stroke="#6b6b6b" strokeWidth={i % 5 === 0 ? 1.4 : 1} />
        ))}
        <line className="cs-blue" x1="160" x2="160" y1="70" y2="180" stroke="#2f6bff" strokeWidth="2.4" strokeLinecap="round" />
      </g>
      {/* captions + step dots */}
      {["Cut a thin strip", "Turn it all the way round your finger", "Draw a line across the paper", "Measure between the lines"].map((text, i) => (
        <text key={text} className={`cs-cap cs-c${i + 1}`} x="260" y="18" textAnchor="middle">
          {text}
        </text>
      ))}
      {[0, 1, 2, 3].map((i) => (
        <g key={i}>
          <circle cx={215 + i * 30} cy="246" r="9" fill="#d9d9d9" />
          <g className={`cs-dot cs-d${i + 1}`}>
            <circle cx={215 + i * 30} cy="246" r="9" fill="#111" />
          </g>
          <text x={215 + i * 30} y="250" textAnchor="middle" fontSize="11" fontWeight="600" fill="#fff">
            {i + 1}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function CalibrationGuide({ kind, fingerLabel, onClose }: { kind: CalGuideKind; fingerLabel: string; onClose: () => void }) {
  const steps: [string, string][] =
    kind === "card"
      ? [
          ["Take a standard-size card.", "A bank or loyalty card works. It must be the same size as a credit card."],
          ["Hold it flat on the screen.", "Place it right on the dashed outline."],
          ["Resize the outline.", "Use the slider or the − and + buttons until it matches the card."],
        ]
      : kind === "ring"
        ? [
            ["Pick a ring.", `Choose one that fits you well on your ${fingerLabel}.`],
            ["Lay it flat on the screen.", "Put it on top of the dashed circle."],
            ["Resize the circle.", "Make it neither smaller nor bigger than the inside edge of the ring."],
          ]
        : [
            ["Lay your strip on the ruler.", "Put its first line exactly on 0 and keep it straight."],
            ["Move the blue line.", "Slide it until it sits on the second line."],
            ["Continue.", "We turn that length into your size."],
          ];
  const heading = { card: "Calibrate your screen", ring: "Measure your ring", strip: "Measure your strip" }[kind];
  const title = { card: "Let's turn your screen into a ruler", ring: "Now, measure your ring", strip: "Now, measure your strip" }[kind];
  const desc = {
    card: "A quick, one-time step so everything on screen shows at its true size.",
    ring: "Your ring tells us exactly how your finger measures. It takes a few seconds.",
    strip: "Lay the strip you marked on the screen and tell us how long it is between its two lines.",
  }[kind];
  return (
    <div className="velia-scrim" style={{ zIndex: 80 }} role="presentation" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="cal-guide-title" className="velia-modal" onClick={(e) => e.stopPropagation()}>
        <div className="velia-m-head">
          <h2 id="cal-guide-title">{heading}</h2>
          <button type="button" className="velia-m-close" aria-label="Close" onClick={onClose}>
            <img src="/velia/icon-close.svg" alt="" />
          </button>
        </div>
        <div className="velia-m-body">
          <div className="velia-guide">
            <div className="velia-head">
              <h1 className="velia-h1">{title}</h1>
              {kind !== "card" && <p className="velia-desc">{desc}</p>}
            </div>
            {kind === "card" ? (
              <img
                className="cg-gif"
                src="/velia/guide/calibrate-screen.gif?v=14"
                alt="Every screen is different, but a standard bank card is always the same size. Hold a card against your screen: grab the circle, drag it left or right until the outline shrinks or grows to fit the card, then release it."
              />
            ) : (
              <>
                <img
                  className="cg-gif"
                  src={kind === "ring" ? "/velia/guide/ring-measure.gif?v=1" : "/velia/guide/strip-measure.gif?v=1"}
                  alt={kind === "ring" ? "Lay your ring on the screen, on the dashed circle, and resize the circle until it matches the inside edge of the ring." : "Lay the strip on the ruler, first line on 0, and slide the blue line to the second line."}
                />
                <ol className="velia-guide-steps all">
                  {steps.map(([stepTitle, text], index) => (
                    <li key={stepTitle}>
                      <span className="n">{index + 1}</span>
                      <p>
                        <strong>{stepTitle}</strong> <span>{text}</span>
                      </p>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        </div>
        <div className="velia-m-foot" aria-hidden />
        <div className="velia-f-row center">
          <Pill onClick={onClose}>Got it</Pill>
        </div>
      </div>
    </div>
  );
}
