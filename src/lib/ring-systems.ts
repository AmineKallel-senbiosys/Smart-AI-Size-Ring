import { RING_SIZES } from "./ring-sizes";

/** Ways a jeweler can give a ring size: inner circumference in mm, or a US / UK / EU (ISO 8653) size. */
export type RingSystem = "mm" | "us" | "uk" | "eu";

export type SystemSize = { label: string; mm: number };

const round1 = (n: number) => Math.round(n * 10) / 10;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** US 3 to 13 in half sizes (circumference from the standard chart). */
export const US_SYSTEM_SIZES: SystemSize[] = RING_SIZES.filter((row) => row.us >= 3 && row.us <= 13 && row.us * 2 === Math.round(row.us * 2)).map((row) => ({
  label: String(row.us),
  mm: round1(row.circumferenceMm),
}));

/** UK / Australia: letters with half sizes, one step = 1.25 mm of circumference, C = 40 mm (BS 6820). F to Z½. */
export const UK_SYSTEM_SIZES: SystemSize[] = (() => {
  const out: SystemSize[] = [];
  for (let i = LETTERS.indexOf("F"); i <= LETTERS.indexOf("Z"); i++) {
    const mm = 40 + 1.25 * (i - LETTERS.indexOf("C"));
    out.push({ label: LETTERS[i], mm: round1(mm) });
    out.push({ label: `${LETTERS[i]}½`, mm: round1(mm + 0.625) });
  }
  return out;
})();

/** EU (ISO 8653): the size is the inner circumference in mm. */
export const EU_SYSTEM_SIZES: SystemSize[] = Array.from({ length: 27 }, (_, i) => ({ label: String(44 + i), mm: 44 + i }));

export const SYSTEM_SIZES: Record<Exclude<RingSystem, "mm">, SystemSize[]> = { us: US_SYSTEM_SIZES, uk: UK_SYSTEM_SIZES, eu: EU_SYSTEM_SIZES };
export const SYSTEM_NAME: Record<RingSystem, string> = { mm: "mm", us: "US", uk: "UK", eu: "EU" };
