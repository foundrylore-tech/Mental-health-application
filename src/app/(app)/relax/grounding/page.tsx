import type { Metadata } from "next";
import { GroundingExerciseView } from "@/components/app/grounding-exercise";

export const metadata: Metadata = { title: "Grounding Activities", robots: { index: false } };

export default async function GroundingPage({
  searchParams,
}: {
  searchParams: Promise<{ exercise?: string }>;
}) {
  const params = await searchParams;
  return <GroundingExerciseView initialExercise={params.exercise} />;
}
