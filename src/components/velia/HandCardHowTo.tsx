import "./hand-card-guide.css";

const HAND = "/velia/guide/hc-hand.webp?v=1";


const CAPS: { cls: string; n: number; text: string }[] = [
  { cls: "hc-c1", n: 1, text: "Hand flat, card above it" },
  { cls: "hc-c2", n: 2, text: "Phone flat above both" },
];

// scene (viewBox 280 x 320): marble table, the hand, the card
const CARD = { x: 97, y: 60, w: 86, h: 54.2 };
const HAND_BOX = { x: 62, y: 126, w: 150, h: 239 };

// the phone, held above the table (its screen shows the same scene as the camera sees it)
const PH = { x: 77, y: 22, w: 126, h: 248 };
const SCR = { x: PH.x + 5, y: PH.y + 5, w: PH.w - 10, h: PH.h - 10 };
const S = 0.66; // scene scale inside the screen
const TX = SCR.x + SCR.w / 2 - 137 * S;
const TY = SCR.y;

function Card() {
  return (
    <g>
      <rect x={CARD.x} y={CARD.y} width={CARD.w} height={CARD.h} rx="5" fill="url(#hc-card)" />
      <rect x={CARD.x + 9} y={CARD.y + 15} width="13" height="10" rx="2" fill="#d8b46a" />
      <path d={`M${CARD.x + 9} ${CARD.y + 20}h13M${CARD.x + 15.5} ${CARD.y + 15}v10`} stroke="#9c7d3d" strokeWidth=".7" />
      <rect x={CARD.x} y={CARD.y} width={CARD.w} height={CARD.h} rx="5" fill="url(#hc-card-shine)" />
    </g>
  );
}

/** Animated guide for the phone intro: hand flat on marble, card above the fingers, phone held level above both. 12 s loop. */
export function HandCardHowTo() {
  return (
    <svg className="hc" viewBox="0 0 280 320" role="img" aria-label="Two steps: lay your hand flat with your fingers spread and a card above your fingers, then hold your phone flat above both so the hand and the card are inside the frames. The photo is taken automatically.">
      <defs>
        <linearGradient id="hc-bg" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#f7f7f8" />
          <stop offset="1" stopColor="#ececee" />
        </linearGradient>
        <linearGradient id="hc-card" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#22356a" />
          <stop offset="1" stopColor="#0c1530" />
        </linearGradient>
        <linearGradient id="hc-card-shine" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".16" />
          <stop offset=".45" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hc-titan" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#bdbdc2" />
          <stop offset=".18" stopColor="#f1f1f3" />
          <stop offset=".5" stopColor="#9d9da3" />
          <stop offset=".82" stopColor="#e4e4e7" />
          <stop offset="1" stopColor="#a9a9af" />
        </linearGradient>
        <filter id="hc-sh" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="3.2" floodColor="#1c2230" floodOpacity=".28" />
        </filter>
        <filter id="hc-sh-card" x="-20%" y="-30%" width="140%" height="170%">
          <feDropShadow dx="0" dy="3" stdDeviation="2.6" floodColor="#0b1020" floodOpacity=".35" />
        </filter>
        <filter id="hc-sh-phone" x="-40%" y="-20%" width="180%" height="150%">
          <feDropShadow dx="0" dy="16" stdDeviation="10" floodColor="#0b1020" floodOpacity=".36" />
        </filter>
        <clipPath id="hc-screen">
          <rect x={SCR.x} y={SCR.y} width={SCR.w} height={SCR.h} rx="22" />
        </clipPath>
      </defs>

      {/* plain light background */}
      <rect x="0" y="0" width="280" height="320" fill="url(#hc-bg)" />

      {/* 1 the hand */}
      <g className="hc-hand">
        <image href={HAND} x={HAND_BOX.x} y={HAND_BOX.y} width={HAND_BOX.w} height={HAND_BOX.h} filter="url(#hc-sh)" />
      </g>

      {/* the card, above the fingers */}
      <g className="hc-card" filter="url(#hc-sh-card)">
        <Card />
      </g>

      {/* 2 the phone */}
      <g className="hc-phone">
        <g filter="url(#hc-sh-phone)">
          <rect x={PH.x} y={PH.y} width={PH.w} height={PH.h} rx="30" fill="url(#hc-titan)" />
        </g>
        <rect x={PH.x - 2.2} y="76" width="2.4" height="11" rx="1" fill="#a2a2a8" />
        <rect x={PH.x - 2.2} y="98" width="2.4" height="22" rx="1" fill="#a2a2a8" />
        <rect x={PH.x - 2.2} y="126" width="2.4" height="22" rx="1" fill="#a2a2a8" />
        <rect x={PH.x + PH.w - 0.2} y="112" width="2.4" height="36" rx="1" fill="#a2a2a8" />
        <rect x={PH.x + 1.6} y={PH.y + 1.6} width={PH.w - 3.2} height={PH.h - 3.2} rx="28.4" fill="#0a0a0c" />
        {/* the screen: the camera view of the same scene */}
        <g clipPath="url(#hc-screen)">
          <rect x={SCR.x} y={SCR.y} width={SCR.w} height={SCR.h} fill="#eef0f2" />
          <g transform={`translate(${TX} ${TY}) scale(${S})`}>
            <rect x="0" y="0" width="280" height="362" fill="url(#hc-bg)" />
            <image href={HAND} x={HAND_BOX.x} y={HAND_BOX.y} width={HAND_BOX.w} height={HAND_BOX.h} filter="url(#hc-sh)" />
            <g filter="url(#hc-sh-card)">
              <Card />
            </g>
            <rect className="hc-zone" x={CARD.x - 7} y={CARD.y - 7} width={CARD.w + 14} height={CARD.h + 14} rx="10" />
            <rect className="hc-zone" x={HAND_BOX.x - 7} y={HAND_BOX.y - 5} width={HAND_BOX.w + 14} height="227" rx="11" />
            <g className="hc-level">
              <circle cx="137" cy="252" r="26" fill="rgba(255,255,255,.55)" stroke="#1fa33a" strokeWidth="4.4" />
              <circle cx="137" cy="252" r="7" fill="#1fa33a" />
            </g>
          </g>
          <rect className="hc-flash" x={SCR.x} y={SCR.y} width={SCR.w} height={SCR.h} fill="#fff" />
          <g className="hc-done">
            <circle cx={SCR.x + SCR.w / 2} cy="170" r="22" fill="#1fa33a" />
            <path d={`M${SCR.x + SCR.w / 2 - 9} 170l6.5 6.5l12.5-13`} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
        <rect x="122" y="33" width="36" height="10.5" rx="5.25" fill="#000" />
        <rect x={PH.x + 1.6} y={PH.y + 1.6} width={PH.w - 3.2} height={PH.h - 3.2} rx="28.4" fill="none" stroke="rgba(255,255,255,.14)" strokeWidth=".8" />
      </g>

      {/* reel-style progress bars, step number and caption */}
      {[0, 1].map((i) => (
        <g key={`bar${i}`}>
          <rect x={14 + i * 128} y="9" width="124" height="3.2" rx="1.6" fill="rgba(128,128,138,.45)" />
          <rect className={`hc-bar hc-b${i + 1}`} x={14 + i * 128} y="9" width="124" height="3.2" rx="1.6" fill="#111" stroke="rgba(255,255,255,.7)" strokeWidth=".7" />
        </g>
      ))}
      {CAPS.map((c) => (
        <g key={c.cls} className={`hc-cap ${c.cls}`}>
          <rect x="30" y="280" width="220" height="30" rx="15" fill="rgba(17,17,17,.86)" />
          <circle cx="47" cy="295" r="9" fill="#fff" />
          <text x="47" y="299" textAnchor="middle" fontSize="11" fontWeight="700" fill="#111">
            {c.n}
          </text>
          <text x="63" y="299.4" fontSize="12.5" fontWeight="600" fill="#fff">
            {c.text}
          </text>
        </g>
      ))}
    </svg>
  );
}
