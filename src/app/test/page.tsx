import type { Metadata } from "next";
import { VeliaPdp } from "@/components/velia/VeliaPdp";

export const metadata: Metadata = { robots: { index: false, follow: false } };

type Props = {
  searchParams?: Promise<{ size?: string }>;
};

/** Same experience as the main page, but the sizing flow stops at "Recommended size" (desktop and phone). */
export default async function TestPage({ searchParams }: Props) {
  const params = searchParams ? await searchParams : {};
  return <VeliaPdp test openSizingOnMount={params.size === "open"} />;
}
