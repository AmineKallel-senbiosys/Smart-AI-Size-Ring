import type { Metadata } from "next";
import { VeliaPdp } from "@/components/velia/VeliaPdp";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Same experience as the main page, but the sizing flow stops at "Recommended size" (desktop and phone). */
export default function TestPage() {
  return <VeliaPdp test />;
}
