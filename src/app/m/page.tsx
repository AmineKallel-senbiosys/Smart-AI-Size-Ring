import type { Metadata } from "next";
import { PhoneFlow } from "@/components/onehand/PhoneFlow";

export const metadata: Metadata = { title: "Find your size" };

type Props = { searchParams?: Promise<{ s?: string; f?: string; p?: string; h?: string; t?: string }> };

/** Phone side of the sizing flow: opened from the QR code on the desktop modal. */
export default async function PhonePage({ searchParams }: Props) {
  const params = searchParams ? await searchParams : {};
  const id = params.s && /^[a-f0-9-]{8,64}$/i.test(params.s) ? params.s : null;
  // a retake: the size shown before (checked, it is only text on the screen)
  const fingers = ["little", "ring", "middle", "index", "thumb"] as const;
  const finger = fingers.find((item) => item === params.f);
  const display = params.p && /^\d{1,2}( or \d{1,2})?$/.test(params.p) ? params.p : null;
  const hand = params.h === "left" || params.h === "right" ? params.h : undefined;
  return <PhoneFlow sessionId={id} test={params.t === "1"} previous={finger && display ? { finger, display, hand } : undefined} />;
}
