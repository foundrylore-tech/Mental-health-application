import { Wind } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/app/coming-soon";

export const metadata: Metadata = { title: "Relax", robots: { index: false } };

export default function RelaxPage() {
  return (
    <ComingSoon
      eyebrow="Relax"
      title="Relax"
      tone="primary"
      description="Gentle ways to slow down and ease tension for a few minutes."
      icon={<Wind />}
      emptyTitle="Relaxing activities are on their way"
      emptyDescription="Breathing and grounding exercises will live here. Nothing to do yet. Take a slow breath if you like."
      planned={[
        "Guided breathing exercises",
        "Grounding activities for racing thoughts",
        "Short mindfulness moments",
        "Soft, relaxing sounds",
      ]}
    />
  );
}
