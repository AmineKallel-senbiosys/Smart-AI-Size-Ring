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
export const KIT_LINE = "Still unsure? Order a sizing kit for $20, fully deducted from your ring.";

/** how a method is called inside a sentence */
const OWN: Record<RuleMethod, string> = {
  camera: "your photo",
  known: "your jeweler's size",
  kit: "your sizing kit",
  ring: "your ring",
  strip: "your paper strip",
};
/** the same, without "your" (used in lists between brackets) */
const SHORT: Record<RuleMethod, string> = { camera: "photo", known: "jeweler's size", kit: "sizing kit", ring: "ring", strip: "paper strip" };
/** what the customer can do about one method */
const REDO: Record<RuleMethod, string> = {
  camera: "retake your photo",
  known: "check your jeweler's size",
  kit: "check the size shown on your sizing kit",
  ring: "measure your ring again",
  strip: "redo your paper strip",
};
/** short names used by the short messages ("Photo and sizing kit agree: US 10.") */
const SN: Record<RuleMethod, string> = { camera: "photo", known: "jeweler", kit: "sizing kit", ring: "ring", strip: "paper strip" };
/** "re-check your sizing kit" (short messages) */
const RECHECK: Record<RuleMethod, string> = {
  camera: "retake your photo",
  known: "re-check your jeweler's size",
  kit: "re-check your sizing kit",
  ring: "measure your ring again",
  strip: "redo your paper strip",
};
const ORDER: RuleMethod[] = ["camera", "known", "kit", "ring", "strip"];
const isPrecise = (id: RuleMethod) => id === "known" || id === "kit";

/** "US 13 is above our range." (the size the customer typed, when we know it) */
const rangeLead = (entered?: number, dir?: "above" | "below", noMatch?: boolean) =>
  noMatch ? `${entered != null ? `US ${entered}` : "This size"} is inside our range but has no match with our sizes.` : `${entered != null ? `US ${entered}` : "This size"} is ${dir ?? "outside"} our range.`;
/** what to do about a size outside our range */
const rangeAdvice = (dir?: "above" | "below") => `Try a ${dir === "above" ? "slimmer" : dir === "below" ? "bigger" : "different"} finger, or double-check your size.`;

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const sorted = (ids: RuleMethod[]) => ORDER.filter((id) => ids.includes(id));
const join = (parts: string[], last = "and") => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${last} ${parts[parts.length - 1]}`);
/** "your photo, your ring and your sizing kit" */
const own = (ids: RuleMethod[]) => join(sorted(ids).map((id) => OWN[id]));
/** "photo and sizing kit" */
const sn = (ids: RuleMethod[]) => join(sorted(ids).map((id) => SN[id]));
const recheckList = (ids: RuleMethod[]) => join(sorted(ids).map((id) => RECHECK[id]), "or");
const redoList = (ids: RuleMethod[]) => join(sorted(ids).map((id) => REDO[id]), "or");
/** "says" for one method, "say" for several */
const says = (ids: RuleMethod[]) => (ids.length > 1 ? "say" : "says");
/** one size chart step = 2 US sizes */
const steps = (a: number, b: number) => Math.round(Math.abs(a - b) / 2);
const usList = (sizes: number[]) => `US ${join([...sizes].sort((a, b) => a - b).map(String))}`;

type Measure = { id: RuleMethod; us: number; shown?: number };
/** the size to quote for a method: what the customer entered (US 5), not the chart size it was rounded to (US 6) */
const sz = (m: { us: number; shown?: number }) => m.shown ?? m.us;
/** " That's a 1-size gap." only when the sizes quoted in the message really are one chart step (2 US sizes) apart: kit US 9 vs photo US 12 is a gap of 3, so no such sentence */
const gap = (a: number, b: number) => (Math.abs(a - b) === 2 ? " That's a 1-size gap." : "");

const result = (rule: string, message: string, size: number | null): RuleResult => ({ rule, message, size, tone: size != null ? "ok" : "check" });

/** Same sentences, without the invitation to add another method (used when all methods are already done). */
function withoutMore(text: string): string {
  return text
    .replace(/Add one more method to confirm your size\./, "Redo a measurement to confirm your size.")
    .replace(/entered, redo a measurement, or add another method to break the tie\./, "entered, or redo a measurement.")
    .replace(/, ([^,.]+), or add (?:another|a) method( to confirm your size)?\./g, ", or $1$2.")
    .replace(/, add (?:another|a) method, or /g, ", or ")
    .replace(/,? or add (?:another|a) method( to confirm your size)?\./g, ".")
    .replace(/ or add (?:another|a) method\./g, ".");
}

/**
 * The message is one main sentence block, then smaller lines under it, separated by "\n":
 *  1) "Sizing kit US 11 matches US 12 in our sizes." when the size typed for the sizing kit is rounded to a chart size,
 *  2) the comfort line (always on its own line, never inside the main text),
 *  3) the sizing kit line (messages that give no size).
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
  const kit = input.others.find((m) => m.id === "kit" && m.us != null && m.shown != null && m.shown !== m.us);
  if (kit) subs.push(`Sizing kit US ${kit.shown} matches US ${kit.us} in our sizes.`);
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
  const sized = input.others.filter((o) => o.us != null).map((o) => ({ id: o.id as RuleMethod, us: o.us as number, between: o.between, shown: o.shown }));
  const outside = input.others.filter((o) => o.us == null);

  // ---- R14: the two precise methods (jeweler and sizing kit) disagree by 1 size: nobody can say which one is right
  const jeweler = sized.find((m) => m.id === "known");
  const kit = sized.find((m) => m.id === "kit");
  if (jeweler && kit && steps(jeweler.us, kit.us) === 1) {
    const big = Math.max(jeweler.us, kit.us);
    return result(
      "R14",
      `${cap(SN.known)} says US ${sz(jeweler)}, ${SN.kit} says US ${sz(kit)}. We recommend US ${big}. ${COMFORT_LINE}`,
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
      return result(
        "R10",
        isPrecise(id)
          ? `${rangeLead(entered, dir, noMatch)} ${rangeAdvice(dir)}`
          : `${cap(OWN[id])} size is ${dir ?? "outside"} our range. ${rangeAdvice(dir)}`,
        null,
      );
    }
    if (camera) return result("R6", "Your photo is done. Add one more method and we'll recommend your size.", null);
    return result("R9", "We couldn't read this photo. Retake it with your hand flat, in good light.", null);
  }

  // ---- the camera gave two sizes (R7 / R8)
  if (camera && camera.lo !== camera.hi) return twoSizes(camera.lo, camera.hi, sized);

  // ---- the camera gave one size, or no size (R9)
  const measures: Measure[] = camera ? [{ id: "camera", us: camera.lo }, ...sized] : sized;
  if (measures.length === 1) {
    const only = measures[0];
    return isPrecise(only.id)
      ? result("R9", `Based on ${OWN[only.id]}, we recommend US ${only.us}.`, only.us)
      : result("R9", `${cap(OWN[only.id])} says US ${only.us}. Add one more method to confirm your size.`, null);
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
  if (precise.length === 1 && less.length === 1) {
    return result(
      rule,
      `${cap(SN[pIds[0]])} says US ${sz(precise[0])}, ${SN[lIds[0]]} says US ${sz(less[0])}. We recommend US ${p}.${comfort} Unsure? ${cap(REDO[lIds[0]])}.`,
      p,
    );
  }
  // R11 (precise methods smaller) / R12 (precise methods bigger)
  return result(
    rule,
    `${cap(sn(pIds))} ${says(pIds)} US ${sz(precise[0])}, ${sn(lIds)} ${says(lIds)} US ${sz(less[0])}. We recommend US ${p}.${p > l ? ` ${COMFORT_LINE}` : ` ${cap(redoList(lIds))} to be sure.`}`,
    p,
  );
}

/** R3: two measures that are too far apart (aText = the size(s) written for the first method) */
function tooFar(aId: RuleMethod, aText: string, b: Measure): RuleResult {
  let action: string;
  if (aId === "camera") action = isPrecise(b.id) ? `${cap(RECHECK[b.id])} or ${RECHECK.camera}.` : `${cap(RECHECK.camera)}, ${RECHECK[b.id]}, or add a method.`;
  else if (isPrecise(aId) && isPrecise(b.id)) action = "Re-check your sizes or add a method.";
  else if (isPrecise(aId) || isPrecise(b.id)) {
    const [p, l] = isPrecise(aId) ? [aId, b.id] : [b.id, aId];
    action = `${cap(RECHECK[p])} or ${RECHECK[l]}.`;
  } else action = "Measure again or add a method.";
  const nm = (id: RuleMethod) => (id === "known" ? "jeweler's size" : SN[id]);
  return result("R3", `${cap(nm(aId))} (${aText}) and ${nm(b.id)} (US ${sz(b)}) are too far apart. ${action} ${KIT_LINE}`, null);
}

/** one size per method: R1, R2, R3, R4, R5, R9 (several methods), R11, R12, R13 */
function general(all: Measure[], hasCamera: boolean): RuleResult {
  const distinct = [...new Set(all.map((m) => m.us))];
  if (distinct.length === 1) return result("R1", `All your measurements match. Your size is US ${distinct[0]}.`, distinct[0]);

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
    if (steps(a.us, b.us) >= 2) return tooFar(a.id, `US ${sz(a)}`, b);
    // the photo and the ring / paper strip, 1 size apart (R2 b, c)
    if (a.id === "camera") return result("R2", `Photo says US ${a.us}, ${SN[b.id]} says US ${sz(b)}. ${cap(REDO[b.id])} or add a method.`, null);
    return split(all);
  }

  if (distinct.length >= 3) {
    return result("R13", `${distinct.length} different sizes (${usList(distinct)}). Re-check your sizes or redo a measurement. ${KIT_LINE}`, null);
  }

  // two different sizes, 3 or more measures: the biggest group (R4) or a tie (R5)
  const groups = distinct.map((us) => ({ us, list: all.filter((m) => m.us === us) })).sort((x, y) => y.list.length - x.list.length);
  if (groups[0].list.length === groups[1].list.length) return split(all);
  const [big, small] = groups;
  const bigIds = big.list.map((m) => m.id);
  const smallIds = small.list.map((m) => m.id);
  if (big.list.some((m) => isPrecise(m.id))) {
    const comfort = big.us > small.us ? ` ${COMFORT_LINE}` : "";
    return result("R4", `${cap(sn(bigIds))} agree: US ${big.us}.${comfort}`, big.us);
  }
  const isolated = smallIds.some(isPrecise) ? smallIds.filter(isPrecise) : smallIds;
  return result("R4", `${cap(sn(bigIds))} say US ${big.us}, ${sn(smallIds)} ${says(smallIds)} US ${small.us}. ${cap(recheckList(isolated))} or add a method.`, null);
}

/** R5: the measurements are split between two sizes and nothing wins */
function split(all: Measure[]): RuleResult {
  const groups = [...new Set(all.map((m) => m.us))]
    .map((us) => ({ us, ids: sorted(all.filter((m) => m.us === us).map((m) => m.id)) }))
    .sort((x, y) => ORDER.indexOf(x.ids[0]) - ORDER.indexOf(y.ids[0]));
  return result(
    "R5",
    `Your measurements are split: ${groups.map((g) => `US ${g.us} (${g.ids.map((id) => SHORT[id]).join(", ")})`).join(" and ")}. Check the sizes you entered, redo a measurement, or add another method to break the tie. ${KIT_LINE}`,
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
        return result("R7", `US ${m.between} sits between your photo's sizes. We recommend US ${hi}. ${COMFORT_LINE}`, hi);
      }
      if (isPrecise(m.id) || m.us === hi) return result("R7", `Your photo and ${OWN[m.id]} agree on US ${m.us}. We recommend US ${m.us}.`, m.us);
      // a less precise method (ring, paper strip) on the smaller size: two measures point to it, so it wins; the customer can still choose the looser one
      return result(
        "R7",
        `Your photo says ${pair}, and ${OWN[m.id]} says US ${m.us}. We recommend US ${lo}. Take US ${lo} if you like a snug fit, or US ${hi} if you like it a little loose. ${COMFORT_LINE}`,
        lo,
      );
    }
    if (outsideBy(m.us) === 1) {
      if (isPrecise(m.id) && m.us > hi) {
        return result("R7", `Your photo says ${pair}, but ${OWN[m.id]} says US ${sz(m)}.${gap(sz(m), hi)} We recommend US ${m.us}, based on ${OWN[m.id]}. ${COMFORT_LINE} To be sure, you can ${REDO.camera}.`, m.us);
      }
      if (isPrecise(m.id)) return result("R7", `Your photo says ${pair}, but ${OWN[m.id]} says US ${sz(m)}. ${cap(REDO[m.id])}, or ${REDO.camera}.`, null);
      return result("R7", `Your photo says ${pair}, but ${OWN[m.id]} says US ${sz(m)}. ${cap(REDO[m.id])} or add another method.`, null);
    }
    return tooFar("camera", pair, m);
  }

  // R8: two or more other methods
  const distinct = [...new Set(sized.map((m) => m.us))];
  if (distinct.length >= 3) {
    return result("R13", `${distinct.length} different sizes (${usList(distinct)}). Re-check your sizes or redo a measurement. ${KIT_LINE}`, null);
  }
  const ids = sized.map((m) => m.id);

  // A) every other method agrees on one of the camera sizes
  if (distinct.length === 1 && inPair(distinct[0])) {
    return result("R8-A", `${cap(sn(ids))} agree: US ${distinct[0]}.`, distinct[0]);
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
        `${cap(sn(pIds))} ${says(pIds)} US ${sz(precise[0])}, ${sn(aIds)} ${says(aIds)} US ${sz(against[0])}. We recommend US ${sp}.${comfort} ${cap(redoList(aIds))} to be sure.`,
        sp,
      );
    }
    // E) no precise method (or two precise methods that disagree): the bigger size
    return result("R8-E", `Your results sit between US ${lo} and US ${hi}. We recommend US ${hi}. ${COMFORT_LINE}`, hi);
  }

  // C) ONE method is far away (2+ sizes outside the camera sizes): that method probably has a problem
  const far = sized.filter((m) => outsideBy(m.us) >= 2);
  if (far.length === 1) {
    const f = far[0];
    const rest = sized.filter((m) => m !== f);
    const s = rest[0].us;
    if (rest.every((m) => m.us === s) && inPair(s)) {
      if (isPrecise(f.id)) return result("R8-C", `${cap(OWN[f.id])} (US ${sz(f)}) is far from the rest. Re-check it.`, null);
      // only less precise methods agree: the bigger size, unless two or more of them agree on the smaller one
      const rec = rest.some((m) => isPrecise(m.id)) || s === hi || rest.length >= 2 ? s : hi;
      return result("R8-C", `${cap(OWN[f.id])} is far from your other measurements. Based on ${own(["camera", ...rest.map((m) => m.id)])}, we recommend US ${rec}. You can also ${REDO[f.id]}.`, rec);
    }
  }

  // D) anything else
  return result("R8-D", `Results don't match yet. Re-check your sizes or add a method. ${KIT_LINE}`, null);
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
    return { lead: `Your jeweler's size says US ${known?.shown ?? known?.us} and your sizing kit says US ${kit?.shown ?? kit?.us}.`, accent: `We recommend US ${res.size}, or check both sizes.` };
  }
  if (res.rule === "R13") {
    return { lead: `Your methods give ${distinct.length} different sizes (${usList(distinct)}).`, accent: "Check your entries or redo a measurement." };
  }
  if (res.rule === "R10") {
    const out = input.others.find((m) => m.us == null && isPrecise(m.id) && m.entered != null);
    const outAny = input.others.find((m) => m.us == null);
    return { lead: out ? rangeLead(out.entered, out.dir, out.noMatch) : outAny ? `${cap(OWN[outAny.id])} size is ${outAny.dir ?? "outside"} our range.` : "That size is outside our range.", accent: more ? "Redo it, add another method, or try another finger." : "Redo it, or try another finger." };
  }
  if (res.size != null) {
    const only = input.others.length === 1 && !input.camera ? input.others[0] : null;
    if (used === 1 && only) return { lead: `${cap(OWN[only.id])} says US ${only.shown ?? only.us}.`, accent: more ? "Confirm it with another method." : "See your table." };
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
