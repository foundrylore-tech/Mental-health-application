import type { Metadata } from "next";
import { MindfulnessSessionView } from "@/components/app/mindfulness-session";

export const metadata: Metadata = { title: "Short Mindfulness", robots: { index: false } };

export default async function MindfulnessPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string }>;
}) {
  const params = await searchParams;
  return <MindfulnessSessionView initialSession={params.session} />;
}
