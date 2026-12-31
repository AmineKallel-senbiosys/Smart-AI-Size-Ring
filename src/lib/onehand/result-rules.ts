/**
 * Result-screen message engine. It applies the rules R1 to R14 of ring-size-method-combinations.xlsx
 * (sheets "Rules" and "Message conventions") to what the customer measured, and returns the message to show
 * and the size it points to.
 *
 * Sizes are always chart sizes (US 6, 8, 10, 12): the sizing kit / jeweler values are rounded up to the chart
 * before they get here (5, 7, 9, 11 -> 6, 8, 10, 12; 4 or less and 13 or more = outside our sizes = `us: null`).
 *
 * Principles written in the sheet:
 *  - the precise methods (jeweler, sizing kit) win over the less precise ones (photo, ring, paper strip);
 *  - the comfort line is added when we recommend the bigger of the sizes measured;
 *  - the sizing kit line is added at the end of the messages that give no size (R3, R5, R8-D, R13).
 */
export type RuleMethod = "camera" | "known" | "kit" | "ring" | "strip";

export type RuleInput = {
  /** what the photo gave: one size (lo === hi), two neighbouring sizes, or null when it could not size the finger */
  camera: { lo: number; hi: number } | null;
  /** the other methods the customer used; us = null when the value is outside our sizes */
  others: {
    id: Exclude<RuleMethod, "camera">;
    us: number | null;
    /** the odd size that was entered (5, 7, 9, 11) when it was rounded up to `us` */
    between?: number;
    /** the size the customer typed in when it is outside our sizes (e.g. 13): shown in the message */
    entered?: number;
    /** how the customer wrote this size, with its system ("US 8.5", "UK N½", "EU 54", "57.0 mm"): messages quote it as is instead of "US <chart size>" */
    label?: string;
    /** the size the customer actually entered when it was rounded up to the chart (kit US 5 -> chart US 6): messages quote this one */
    shown?: number;
    /** that size is above or below our range (decides "slimmer" or "bigger" finger in the message) */
    dir?: "above" | "below";
    /** the size is inside our range but has no match with our sizes (Indian smart ring 8, 10, 12) */
    noMatch?: boolean;
  }[];
  /** false when every method has already been used: no message may then ask for "another method" (default true) */
  more?: boolean;
};

export type RuleResult = {
  rule: string;
  message: string;
  /** the size the message points to (shown as the big number); null = no size yet */
  size: number | null;
  /** ok = we have a size, check = the customer has something to do */
  tone: "ok" | "check";
};

/* ------------------------------ fixed texts (sheet "Message conventions") ------------------------------ */

export const COMFORT_LINE = "Velia is designed to be worn comfortably, even slightly loose: its sensors all around the ring keep measuring accurately.";
export const KIT_LINE = "Still unsure? Order our sizing kit for $20, fully deducted from your ring.";

/** how a method is called inside a sentence */
const OWN: Record<RuleMethod, string> = {
  camera: "your photo",
  known: "your jeweler's size",
  kit: "your sizing kit",
  ring: "your ring",
  strip: "your paper strip",
};
/** how a method is called in the rule messages ("Your jeweler says US 10"): the same as OWN, but the jeweler is "your jeweler" */
const SUBJ: Record<RuleMethod, string> = { camera: "your photo", known: "your jeweler", kit: "your sizing kit", ring: "your ring", strip: "your paper strip" };
/** what the customer can do about one method */
const REDO: Record<RuleMethod, string> = {
  camera: "retake your photo",
  known: "check your jeweler's size",
  kit: "check your sizing kit",
  ring: "measure your ring again",
  strip: "redo your paper strip",
};
/** short names used by the short messages ("Photo and sizing kit agree: US 10.") */
const SN: Record<RuleMethod, string> = { camera: "photo", known: "jeweler", kit: "sizing kit", ring: "ring", strip: "paper strip" };
const ORDER: RuleMethod[] = ["camera", "known", "kit", "ring", "strip"];
const isPrecise = (id: RuleMethod) => id === "known" || id === "kit";

/** a sizing kit size bigger than our largest (US 13 and up, or the Indian smart ring 12 that has no match) */
const KIT_BIGGER_LEAD = "Sizing kits vary by brand: yours points to a size bigger than our largest, US 12.";
const KIT_BIGGER_TIP = "Try a slimmer finger: Velia works on any of them. Or check your sizing kit.";
const KIT_BIGGER = `${KIT_BIGGER_LEAD} ${KIT_BIGGER_TIP}`;

/** "US 13 is above our range." (the size the customer typed, when we know it) */
const rangeLead = (entered?: number, dir?: "above" | "below", noMatch?: boolean, label?: string) => {
  const what = label ?? (entered != null ? `US ${entered}` : "This size");
  return noMatch ? `${what} is inside our range but has no match with our sizes.` : `${what} is ${dir ?? "outside"} our range.`;
};
/** R10: one method gave a size outside our sizes */
function rangeMessage(id: RuleMethod, entered?: number, dir?: "above" | "below", noMatch?: boolean, label?: string): string {
  // a sizing kit above our range: brands differ, so we explain it instead of quoting the number
  if (id === "kit" && (noMatch || dir === "above")) return KIT_BIGGER;
  const who = cap(SUBJ[id]);
  const size = label ? ` ${label}` : entered != null ? ` US ${entered}` : "";
  const lead = noMatch
    ? `${who} says${size || " a size"}, inside our range but with no match in our sizes. Try a different finger: Velia works on any of them.`
    : `${who} ${size ? `says${size}, ${dir ?? "outside"} our range.` : `size is ${dir ?? "outside"} our range.`} Try a ${dir === "below" ? "wider" : dir === "above" ? "slimmer" : "different"} finger: Velia works on any of them.`;
  return `${lead} Or ${REDO[id]}.`;
}

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const sorted = (ids: RuleMethod[]) => ORDER.filter((id) => ids.includes(id));
const join = (parts: string[], last = "and") => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${last} ${parts[parts.length - 1]}`);
/** "your photo, your ring and your sizing kit" */
const own = (ids: RuleMethod[]) => join(sorted(ids).map((id) => SUBJ[id]));
const redoList = (ids: RuleMethod[]) => join(sorted(ids).map((id) => REDO[id]), "or");
/** "says" for one method, "say" for several */
const says = (ids: RuleMethod[]) => (ids.length > 1 ? "say" : "says");
/** one size chart step = 2 US sizes */
const steps = (a: number, b: number) => Math.round(Math.abs(a - b) / 2);
const usList = (sizes: number[]) => `US ${join([...sizes].sort((a, b) => a - b).map(String))}`;

type Measure = { id: RuleMethod; us: number; shown?: number; label?: string };
/** the size to quote for a method: what the customer entered (US 5), not the chart size it was rounded to (US 6) */
const sz = (m: { us: number; shown?: number }) => m.shown ?? m.us;
/** the size of one method as the customer wrote it: "US 8.5", "UK N½", "EU 54", "57.0 mm" */
const q = (m: { us: number; shown?: number; label?: string }) => m.label ?? `US ${sz(m)}`;

const result = (rule: string, message: string, size: number | null): RuleResult => ({ rule, message, size, tone: size != null ? "ok" : "check" });

/** Same sentences, without the invitation to add another method (used when all methods are already done). */
function withoutMore(text: string): string {
  return text
    .replace(/ Add one more method to confirm your size\./, " Redo a measurement to confirm your size.")
    .replace(/, or try another method\./, ".")
    .replace(/(Redo both|Redo a measurement), or add another method to confirm your size\./g, "$1 to confirm your size.")
    .replace(/ or add another method to confirm your size\./g, " to confirm your size.")
    .replace(/, or add another method to confirm your size\./g, ".")
    .replace(/, ([^,.]+), or add (?:another|a) method\./g, ", or $1.")
    .replace(/, add (?:another|a) method, or /g, ", or ")
    .replace(/,? or add (?:another|a) method\./g, ".")
    .replace(/ or add (?:another|a) method\./g, ".");
}

/**
 * The message is one main sentence block, then smaller lines under it, separated by "\n":
 *  1) the comfort line (always on its own line, never inside the main text),
 *  2) the sizing kit line (messages that give no size).
 */
function withSubLines(input: RuleInput, res: RuleResult): RuleResult {
  let main = res.message;
  let comfort = false;
  let kitLine = false;
  if (main.includes(` ${COMFORT_LINE}`)) {
    main = main.replace(` ${COMFORT_LINE}`, "");
    comfort = true;
  }
  if (main.endsWith(` ${KIT_LINE}`)) {
    main = main.slice(0, main.length - KIT_LINE.length - 1);
    kitLine = true;
  }
  const subs: string[] = [];
  if (comfort) subs.push(COMFORT_LINE);
  if (kitLine) subs.push(KIT_LINE);
  return { ...res, message: [main, ...subs].join("\n") };
}

export function ruleMessage(input: RuleInput): RuleResult {
  const res = ruleCore(input);
  return withSubLines(input, input.more === false ? { ...res, message: withoutMore(res.message) } : res);
}

function ruleCore(input: RuleInput): RuleResult {
  const { camera } = input;
  const sized = input.others.filter((o) => o.us != null).map((o) => ({ id: o.id as RuleMethod, us: o.us as number, between: o.between, shown: o.shown, label: o.label }));
  const outside = input.others.filter((o) => o.us == null);

  // ---- R14: the two precise methods (jeweler and sizing kit) disagree by 1 size: nobody can say which one is right
  const jeweler = sized.find((m) => m.id === "known");
  const kit = sized.find((m) => m.id === "kit");
  if (jeweler && kit && steps(jeweler.us, kit.us) === 1) {
    const big = Math.max(jeweler.us, kit.us);
    return result(
      "R14",
      `${cap(SUBJ.known)} says ${q(jeweler)}, ${SUBJ.kit} says ${q(kit)}. We recommend US ${big}. ${COMFORT_LINE} Unsure? Redo your measurements.`,
      big,
    );
  }

  // ---- nothing usable besides the camera
  if (sized.length === 0) {
    if (outside.length > 0) {
      const id = outside[0].id;
      const entered = outside[0].entered;
      const dir = outside[0].dir;
      const noMatch = outside[0].noMatch;
      return result("R10", rangeMessage(id, entered, dir, noMatch, outside[0].label), null);
    }
    if (camera) return result("R6", "Your photo is done. Add one more method and we'll recommend your size.", null);
    return result("R9", "We couldn't measure your finger from this photo. Retake it with your hand flat and in good light, or try another method.", null);
  }

  // ---- the camera gave two sizes (R7 / R8)
  if (camera && camera.lo !== camera.hi) return twoSizes(camera.lo, camera.hi, sized);

  // ---- the camera gave one size, or no size (R9)
  const measures: Measure[] = camera ? [{ id: "camera", us: camera.lo }, ...sized] : sized;
  if (measures.length === 1) {
    const only = measures[0];
    return isPrecise(only.id)
      ? result("R9", `${cap(SUBJ[only.id])} says ${q(only)}, so we recommend US ${only.us}. Want to double-check? ${cap(REDO.camera)}.`, only.us)
      : result("R9", `${cap(SUBJ[only.id])} says US ${only.us}. ${cap(REDO.camera)} or add another method to confirm your size.`, null);
  }
  return general(measures, camera != null);
}

/** R2 (one precise method and the photo), R9e (the same without a photo), R11 and R12: the precise methods win */
function preciseWins(precise: Measure[], less: Measure[], rule: string): RuleResult {
  const p = precise[0].us;
  const l = less[0].us;
  const comfort = p > l ? ` ${COMFORT_LINE}` : "";
  const pIds = precise.map((m) => m.id);
  const lIds = less.map((m) => m.id);
  const noPhoto = rule === "R9";
  if (precise.length === 1 && less.length === 1) {
    return result(
      rule,
      `${cap(SUBJ[pIds[0]])} says ${q(precise[0])}, ${SUBJ[lIds[0]]} says ${q(less[0])}. We recommend US ${p}.${comfort} Unsure? ${cap(REDO[lIds[0]])}${noPhoto ? ` or ${REDO.camera}` : ""}.`,
      p,
    );
  }
  // R11 (precise methods smaller: the bigger group is named first) / R12 (precise methods bigger)
  const pText = `${cap(own(pIds))} ${says(pIds)} ${q(precise[0])}`;
  const lText = `${own(lIds)} ${says(lIds)} ${q(less[0])}`;
  return result(
    rule,
    p > l
      ? `${pText}, ${lText}. We recommend US ${p}.${comfort} Unsure? ${cap(redoList(lIds))}.`
      : `${cap(own(lIds))} ${says(lIds)} ${q(less[0])}, ${own(pIds)} ${says(pIds)} ${q(precise[0])}. We recommend US ${p}. Unsure? ${cap(redoList(lIds))}.`,
    p,
  );
}

/** R3: two measures that are too far apart (aText = the size(s) written for the first method) */
function tooFar(aId: RuleMethod, aText: string, b: Measure, hasCamera = true): RuleResult {
  const name = (id: RuleMethod) => (id === "known" ? "your jeweler's size" : SUBJ[id]);
  if (!hasCamera) {
    // R9g: no photo
    const lead = `${cap(SUBJ[aId])} says ${aText}, ${SUBJ[b.id]} says ${q(b)}. That's too far apart to recommend a size.`;
    if (isPrecise(aId) && isPrecise(b.id)) return result("R3", `${lead} Check your jeweler's size and your sizing kit, or add another method.`, null);
    if (isPrecise(aId) || isPrecise(b.id)) {
      const [pId, lId] = isPrecise(aId) ? [aId, b.id] : [b.id, aId];
      return result("R3", `${lead} ${cap(REDO[pId])}, or ${REDO[lId]}.`, null);
    }
    return result("R3", `${lead} Redo both, or add another method.`, null);
  }
  const action = aId === "camera" && isPrecise(b.id) ? `${cap(REDO[b.id])}, ${REDO.camera}, or add another method.` : "Redo both, or add another method.";
  return result("R3", `${cap(name(aId))} (${aText}) and ${name(b.id)} (${q(b)}) are too far apart. ${action}`, null);
}

/** one size per method: R1, R2, R3, R4, R5, R9 (several methods), R11, R12, R13 */
function general(all: Measure[], hasCamera: boolean): RuleResult {
  const distinct = [...new Set(all.map((m) => m.us))];
  if (distinct.length === 1) {
    return hasCamera
      ? result("R1", `All your measurements match. Your size is US ${distinct[0]}.`, distinct[0])
      : result("R9", `All your measurements say US ${distinct[0]}, so we recommend US ${distinct[0]}.`, distinct[0]);
  }

  // the precise methods win when they agree with each other and the others agree with each other, 1 size apart
  const precise = all.filter((m) => isPrecise(m.id));
  const less = all.filter((m) => !isPrecise(m.id));
  if (precise.length > 0 && less.length > 0 && precise.every((m) => m.us === precise[0].us) && less.every((m) => m.us === less[0].us) && steps(precise[0].us, less[0].us) === 1) {
    const bigger = precise[0].us > less[0].us;
    if (all.length === 2) return preciseWins(precise, less, !hasCamera ? "R9" : bigger ? "R2" : "R11");
    return preciseWins(precise, less, bigger ? "R12" : "R11");
  }

  if (all.length === 2) {
    const [a, b] = all;
    if (steps(a.us, b.us) >= 2) return tooFar(a.id, q(a), b, hasCamera);
    // the photo and the ring / paper strip, 1 size apart (R2 b, c)
    if (a.id === "camera") return result("R2", `Your photo says US ${a.us}, ${SUBJ[b.id]} says ${q(b)}. Redo both, or add another method to confirm your size.`, null);
    // two less precise methods, no photo, 1 size apart (R9f)
    if (!isPrecise(a.id) && !isPrecise(b.id)) return result("R9", `${cap(SUBJ[a.id])} says ${q(a)}, ${SUBJ[b.id]} says ${q(b)}. Redo a measurement, or add another method to confirm your size.`, null);
    return split(all);
  }

  if (distinct.length >= 3) return manySizes(all, distinct);

  // two different sizes, 3 or more measures: the biggest group (R4) or a tie (R5)
  const groups = distinct.map((us) => ({ us, list: all.filter((m) => m.us === us) })).sort((x, y) => y.list.length - x.list.length);
  if (groups[0].list.length === groups[1].list.length) return split(all);
  const [big, small] = groups;
  const bigIds = big.list.map((m) => m.id);
  const smallIds = small.list.map((m) => m.id);
  if (big.list.some((m) => isPrecise(m.id))) {
    const comfort = big.us > small.us ? ` ${COMFORT_LINE}` : "";
    return result("R4", `${cap(own(bigIds))} ${bigIds.length > 1 ? "agree on" : "says"} US ${big.us}, so we recommend US ${big.us}.${comfort}`, big.us);
  }
  const isolated = smallIds.some(isPrecise) ? smallIds.filter(isPrecise) : smallIds;
  return result(
    "R4",
    `${cap(own(bigIds))} ${says(bigIds)} US ${big.us}, ${own(smallIds)} ${says(smallIds)} US ${small.us}. ${cap(redoList(isolated))}, or add another method to confirm your size.`,
    null,
  );
}

/** "Check your sizes" only makes sense when a jeweler's size or a sizing kit was entered */
const checkSizes = (ids: RuleMethod[]) => (ids.some(isPrecise) ? "Check your sizes, redo a measurement, or add another method." : "Redo a measurement, or add another method.");

/** R13: 3 or more different sizes */
function manySizes(all: Measure[], distinct: number[]): RuleResult {
  return result("R13", `Your measurements give ${distinct.length} different sizes: ${usList(distinct)}. ${checkSizes(all.map((m) => m.id))} ${KIT_LINE}`, null);
}

/** R5: the measurements are split between two sizes and nothing wins */
function split(all: Measure[]): RuleResult {
  const groups = [...new Set(all.map((m) => m.us))]
    .map((us) => ({ us, ids: sorted(all.filter((m) => m.us === us).map((m) => m.id)) }))
    .sort((x, y) => ORDER.indexOf(x.ids[0]) - ORDER.indexOf(y.ids[0]));
  return result(
    "R5",
    `Your measurements are split: ${groups.map((g) => `US ${g.us} (${g.ids.map((id) => SN[id]).join(", ")})`).join(" and ")}. ${checkSizes(all.map((m) => m.id))} ${KIT_LINE}`,
    null,
  );
}

/** the camera gave two neighbouring sizes (lo < hi): R7 (one other method) and R8 (two or more) */
function twoSizes(lo: number, hi: number, sized: (Measure & { between?: number })[]): RuleResult {
  const outsideBy = (us: number) => (us > hi ? steps(us, hi) : us < lo ? steps(us, lo) : 0);
  const inPair = (us: number) => us === lo || us === hi;
  const pair = `US ${lo} or ${hi}`;

  if (sized.length === 1) {
    const m = sized[0];
    if (inPair(m.us)) {
      if (m.between != null && m.us === hi) {
        return result("R7", `${cap(SUBJ[m.id])} says US ${m.between}, between your photo's sizes (${pair}). Velia comes in US 6, 8, 10 and 12, so we recommend US ${hi}. ${COMFORT_LINE}`, hi);
      }
      if (isPrecise(m.id) || m.us === hi) return result("R7", `Your photo and ${SUBJ[m.id]} agree on US ${m.us}, so we recommend US ${m.us}.`, m.us);
      // a less precise method (ring, paper strip) on the smaller size: two measures point to it, so it wins; the customer can still choose the looser one
      return result(
        "R7",
        `Your photo says ${pair}, and ${SUBJ[m.id]} says US ${m.us}. Take US ${lo} for a snug fit, or US ${hi} for a slightly looser fit. ${COMFORT_LINE}`,
        lo,
      );
    }
    if (outsideBy(m.us) === 1) {
      if (isPrecise(m.id) && m.us > hi) {
        return result("R7", `Your photo says ${pair}, ${SUBJ[m.id]} says ${q(m)}. We recommend US ${m.us}. ${COMFORT_LINE} Unsure? ${cap(REDO.camera)}.`, m.us);
      }
      if (isPrecise(m.id)) return result("R7", `Your photo says ${pair}, ${SUBJ[m.id]} says ${q(m)}. ${cap(REDO[m.id])}, ${REDO.camera}, or add another method.`, null);
      return result("R7", `Your photo says ${pair}, ${SUBJ[m.id]} says ${q(m)}. Redo both, or add another method to confirm your size.`, null);
    }
    return tooFar("camera", pair, m);
  }

  // R8: two or more other methods
  const distinct = [...new Set(sized.map((m) => m.us))];
  if (distinct.length >= 3) return manySizes(sized, distinct);
  const ids = sized.map((m) => m.id);

  // A) every other method agrees on one of the camera sizes
  if (distinct.length === 1 && inPair(distinct[0])) {
    return result("R8-A", `Your photo says ${pair}, and ${own(ids)} ${ids.length > 2 ? "all" : "both"} say US ${distinct[0]}. We recommend US ${distinct[0]}.`, distinct[0]);
  }

  if (distinct.length === 2 && distinct.every(inPair)) {
    const precise = sized.filter((m) => isPrecise(m.id));
    // B) a precise method is among them: it wins
    if (precise.length > 0 && precise.every((m) => m.us === precise[0].us)) {
      const sp = precise[0].us;
      const against = sized.filter((m) => m.us !== sp);
      const pIds = precise.map((m) => m.id);
      const aIds = against.map((m) => m.id);
      const comfort = sp > against[0].us ? ` ${COMFORT_LINE}` : "";
      return result(
        "R8-B",
        `Your photo says ${pair}, ${own(pIds)} ${says(pIds)} ${q(precise[0])} and ${own(aIds)} ${says(aIds)} ${q(against[0])}. We recommend US ${sp}.${comfort} Unsure? ${cap(redoList(aIds))}.`,
        sp,
      );
    }
    // E) no precise method (or two precise methods that disagree): the bigger size
    return result("R8-E", `Your measurements are split between US ${lo} and US ${hi}. We recommend US ${hi}. ${COMFORT_LINE}`, hi);
  }

  // C) ONE method is far away (2+ sizes outside the camera sizes): that method probably has a problem
  const far = sized.filter((m) => outsideBy(m.us) >= 2);
  if (far.length === 1) {
    const f = far[0];
    const rest = sized.filter((m) => m !== f);
    const s = rest[0].us;
    if (rest.every((m) => m.us === s) && inPair(s)) {
      if (isPrecise(f.id)) return result("R8-C", `${cap(SUBJ[f.id] === "your jeweler" ? "your jeweler's size" : SUBJ[f.id])} (${q(f)}) doesn't match your other measurements. Please check ${f.id === "known" ? "your jeweler's size" : SUBJ[f.id]}.`, null);
      // only less precise methods agree: the bigger size, unless two or more of them agree on the smaller one
      const rec = rest.some((m) => isPrecise(m.id)) || s === hi || rest.length >= 2 ? s : hi;
      const base = rec === s ? `${cap(own(["camera", ...rest.map((m) => m.id)]))} ${says(["camera", ...rest.map((m) => m.id)])} US ${s}` : `Your photo says ${pair}, and ${own(rest.map((m) => m.id))} ${says(rest.map((m) => m.id))} US ${s}`;
      return result("R8-C", `${cap(SUBJ[f.id])} doesn't match your other measurements. ${base}, so we recommend US ${rec}. Unsure? ${cap(REDO[f.id])}.`, rec);
    }
  }

  // D) anything else
  return result("R8-D", `Your measurements don't match. ${checkSizes(ids)} ${KIT_LINE}`, null);
}

/* ------------------------------ methods page (short headline) ------------------------------ */

/**
 * The headline of the "choose a method" page, once at least one other method was measured.
 * It follows the same rules as the result screen (it asks ruleMessage which case we are in)
 * but says it in a shorter, clearer way and tells what to do next. The result screen is not touched.
 * `more`: false when every method has been used (nothing left to add).
 */
export function hubHeadline(input: RuleInput): { lead: string; accent: string } {
  const more = input.more !== false;
  const res = ruleMessage({ camera: input.camera, others: input.others });
  const sizes: number[] = [];
  if (input.camera) sizes.push(input.camera.lo, input.camera.hi);
  for (const m of input.others) if (m.us != null) sizes.push(m.us);
  const distinct = [...new Set(sizes)].sort((a, b) => a - b);
  const used = (input.camera ? 1 : 0) + input.others.length;

  if (res.rule === "R14") {
    const known = input.others.find((m) => m.id === "known");
    const kit = input.others.find((m) => m.id === "kit");
    return { lead: `Your jeweler's size says ${known?.label ?? `US ${known?.shown ?? known?.us}`} and your sizing kit says ${kit?.label ?? `US ${kit?.shown ?? kit?.us}`}.`, accent: `We recommend US ${res.size}, or check both sizes.` };
  }
  if (res.rule === "R13") {
    return { lead: `Your methods give ${distinct.length} different sizes (${usList(distinct)}).`, accent: "Check your entries or redo a measurement." };
  }
  if (res.rule === "R10") {
    const out = input.others.find((m) => m.us == null && isPrecise(m.id) && (m.entered != null || m.label));
    const outAny = input.others.find((m) => m.us == null);
    if (out?.id === "kit" && out.noMatch) return { lead: KIT_BIGGER_LEAD, accent: KIT_BIGGER_TIP };
    return { lead: out ? rangeLead(out.entered, out.dir, out.noMatch, out.label) : outAny ? `${cap(OWN[outAny.id])} size is ${outAny.dir ?? "outside"} our range.` : "That size is outside our range.", accent: more ? "Redo it, add another method, or try another finger." : "Redo it, or try another finger." };
  }
  if (res.size != null) {
    const only = input.others.length === 1 && !input.camera ? input.others[0] : null;
    if (used === 1 && only) return { lead: `${cap(OWN[only.id])} says ${only.label ?? `US ${only.shown ?? only.us}`}.`, accent: more ? "Confirm it with another method." : "See your table." };
    const lead = distinct.length === 1 ? `All your methods agree on US ${res.size}.` : `We recommend US ${res.size}.`;
    return { lead, accent: more ? "Finish now, or confirm with one more method." : "That's every method. See your table." };
  }
  // here every method is quoted with the size the customer entered (kit US 5, not the chart size 6)
  const quoted = [...new Set([...(input.camera ? [input.camera.lo, input.camera.hi] : []), ...input.others.filter((m) => m.us != null).map((m) => m.shown ?? (m.us as number))])];
  return {
    lead: distinct.length > 0 ? `Your sizes don't match yet (${usList(quoted)}).` : "We can't recommend a size yet.",
    accent: more ? "Redo a measurement, or add another method." : "Check your entries or redo a measurement.",
  };
}
