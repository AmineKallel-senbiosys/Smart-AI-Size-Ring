"use client";

import "./where.css";
import type { FingerKey, Gender, HandSide } from "@/lib/onehand/engine";
import { FINGER_LABEL } from "@/lib/onehand/engine";

export type WearTarget = { hand: HandSide; finger: FingerKey };

const HANDS: HandSide[] = ["left", "right"];
const ORDER: FingerKey[] = ["little", "ring", "middle", "index", "thumb"];

/** Outline of every finger on each photo (viewBox 868 x 1086, the size of the photo). Files: public/velia/hands/{F|M}_{L|R}.webp (back of the hand). */
const PATHS: Record<string, Record<FingerKey, string>> = {"F_R":{"index":"M308 78L297 92L289 114L289 171L298 245L300 312L320 426L326 435L333 437L407 436L414 428L400 316L380 233L361 109L352 90L340 76L331 74Z","middle":"M448 20L437 26L422 49L417 118L422 234L419 279L435 428L440 435L447 437L508 437L515 435L520 428L515 269L500 168L497 51L490 33L478 20Z","ring":"M575 88L566 91L559 98L551 118L550 247L538 342L538 428L543 435L550 437L608 437L615 435L620 428L630 348L626 285L626 120L619 101L607 89L584 91Z","little":"M752 223L721 220L712 227L702 243L668 376L654 415L653 428L660 436L719 437L726 435L732 427L764 263L763 239Z","thumb":"M113 427L106 435L107 452L149 536L159 567L206 660L212 665L222 665L279 621L286 612L286 606L267 573L261 552L252 537L250 523L220 476L176 436L153 426L145 427L138 433L128 427Z"},"F_L":{"little":"M114 226L109 230L101 250L100 287L105 337L121 426L127 435L134 437L198 436L205 428L205 420L180 342L161 248L150 234L140 234L135 238L126 227Z","ring":"M268 84L251 101L243 132L235 321L236 367L243 426L249 435L256 437L316 437L323 435L328 428L328 351L318 255L318 113L306 93L287 93L278 84Z","middle":"M405 13L395 15L383 30L374 58L370 171L353 268L345 428L350 435L357 437L423 437L433 432L452 287L451 227L456 145L454 58L451 46L440 29L426 29L418 41L418 24L412 15Z","index":"M552 72L538 73L525 87L511 119L495 221L475 300L463 370L458 428L465 436L541 437L548 435L554 427L573 319L576 252L587 176L589 119L584 98L577 86Z","thumb":"M761 435L750 435L739 442L733 435L722 433L699 444L656 484L631 523L625 548L593 613L593 621L598 628L657 672L668 672L673 668L714 575L722 545L738 508L766 458L768 443Z"},"M_R":{"index":"M326 98L310 110L301 128L298 184L306 227L313 306L343 426L349 435L356 437L441 436L446 432L448 422L432 395L412 288L393 240L385 173L374 122L358 100L347 96Z","middle":"M481 19L465 24L453 34L446 46L443 61L443 122L448 176L445 268L465 385L465 412L458 418L456 428L461 435L468 437L547 437L557 432L559 416L552 406L547 375L544 255L529 183L526 55L519 35L511 26L499 20Z","ring":"M620 86L603 88L592 94L585 102L579 118L578 248L568 321L570 397L567 411L560 421L562 432L572 437L636 437L643 435L648 428L649 400L661 317L656 261L657 126L649 102L638 92Z","little":"M776 224L757 222L747 225L735 236L727 252L717 289L704 362L685 419L685 428L692 436L756 436L762 431L768 418L779 355L792 306L795 274L792 242L788 234Z","thumb":"M88 465L75 482L75 500L78 506L137 570L151 596L174 615L207 660L218 689L223 693L235 692L283 627L283 603L251 552L221 510L203 492L179 476L130 457L109 457Z"},"M_L":{"little":"M101 226L89 236L84 247L78 292L80 326L98 427L104 435L111 437L175 436L182 428L182 421L158 348L152 292L142 244L135 233L123 225Z","ring":"M248 83L235 89L226 98L218 117L217 253L212 318L225 428L230 435L237 437L297 437L307 432L309 421L305 407L305 307L299 278L295 230L296 114L291 99L283 90L266 91L258 83Z","middle":"M390 21L374 22L360 29L352 38L345 59L343 169L328 267L328 382L324 410L317 421L319 432L329 437L403 437L410 435L415 428L414 379L429 275L425 199L427 59L418 37L407 27Z","index":"M545 93L531 92L515 98L506 108L498 127L482 238L463 296L447 397L437 421L437 428L444 436L526 437L533 435L538 428L563 311L569 231L576 190L574 125L564 105Z","thumb":"M778 482L759 475L733 477L703 488L676 504L650 529L638 550L626 562L591 615L583 622L583 644L639 711L651 712L657 707L672 669L696 631L719 608L732 582L753 553L786 520L790 511L790 497Z"}};

function HandArt({ hand, gender, value, onPick }: { hand: HandSide; gender: Gender; value: FingerKey | null; onPick: (f: FingerKey) => void }) {
  const key = `${gender === "male" ? "M" : "F"}_${hand === "left" ? "L" : "R"}`;
  const side = hand === "left" ? "Left" : "Right";
  return (
    <div className="hp-photo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/velia/hands/${key}.webp`} alt="" className="hp-img" draggable={false} />
      <svg className="hp-svg" viewBox="0 0 868 1086" preserveAspectRatio="none" role="radiogroup" aria-label={`${side} hand`}>
        {ORDER.map((f) => (
          <path
            key={f}
            d={PATHS[key][f]}
            pathLength={1}
            role="radio"
            aria-checked={value === f}
            aria-label={`${side} hand, ${FINGER_LABEL[f]}`}
            tabIndex={0}
            className={`hp-fing ${value === f ? "on" : ""}`}
            onClick={() => onPick(f)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onPick(f);
              }
            }}
          />
        ))}
      </svg>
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
