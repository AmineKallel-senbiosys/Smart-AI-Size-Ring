"use client";

import { SizingModal } from "@/components/velia/SizingModal";

type Props = {
  /** /test: same experience, but the sizing flow stops at "Recommended size" */
  test?: boolean;
};

/**
 * The product page was removed: the project starts directly in the sizing flow
 * ("What was your sex assigned at birth?"). For now the X button and the end of the
 * flow do nothing, so the flow always stays on screen.
 */
export function VeliaPdp({ test = false }: Props) {
  return <SizingModal test={test} onClose={() => {}} onComplete={() => {}} />;
}
