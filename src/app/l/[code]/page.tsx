import type { Metadata } from "next";
import { LinkMeasure } from "@/components/onehand/LinkMeasure";

export const metadata: Metadata = { title: "Find your size", robots: { index: false, follow: false } };

type Props = { params: Promise<{ code: string }> };

/** Short link opened on a computer: continues the ring / paper-strip method that was started on the phone. */
export default async function LinkPage({ params }: Props) {
  const { code } = await params;
  return <LinkMeasure code={/^[a-z0-9]{4,12}$/i.test(code) ? code.toLowerCase() : ""} />;
}
