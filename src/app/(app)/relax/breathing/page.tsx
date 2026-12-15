import type { Metadata } from "next";
import { BreathingExercise } from "@/components/app/breathing-exercise";

export const metadata: Metadata = { title: "Guided Breathing", robots: { index: false } };

export default async function BreathingPage({
  searchParams,
}: {
  searchParams: Promise<{ pattern?: string }>;
}) {
  const params = await searchParams;
  return <BreathingExercise initialPattern={params.pattern} />;
}
