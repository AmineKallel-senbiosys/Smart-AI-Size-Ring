/**
 * Short links that hand a ring / paper-strip measurement from the phone to a computer.
 * The phone creates a link (/l/<6 characters>), the computer opens it, measures, and the result comes back to the phone.
 */
import { fetchJSON } from "@/lib/onehand/engine";
import type { FlowReading } from "@/components/explore/sizing-decision";

export type LinkMethod = "ring" | "strip";
export type LinkState = { method: LinkMethod; finger: string; opened: boolean; result: FlowReading | null; /** counts every measurement sent, so the phone notices a new one */ rev?: number };

const json = { "Content-Type": "application/json" };

export const createLink = (method: LinkMethod, finger: string) =>
  fetchJSON<{ code: string }>("/api/link", { method: "POST", headers: json, body: JSON.stringify({ method, finger }) }, { timeoutMs: 10000 });

export const getLink = (code: string) => fetchJSON<LinkState>(`/api/link/${code}`, {}, { timeoutMs: 10000 });

export const putLink = (code: string, body: { opened?: true; result?: FlowReading }) =>
  fetchJSON<{ ok: true }>(`/api/link/${code}`, { method: "PUT", headers: json, body: JSON.stringify(body) }, { timeoutMs: 10000 });

/** the short address that opens on the computer */
export function linkUrl(code: string): string {
  const base = (process.env.NEXT_PUBLIC_PUBLIC_URL || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/$/, "");
  return `${base}/l/${code}`;
}
