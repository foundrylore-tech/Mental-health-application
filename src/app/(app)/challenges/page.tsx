import type { Metadata } from "next";
import { DailyChallengesWorkspace } from "@/components/app/daily-challenges-workspace";

export const metadata: Metadata = { title: "Daily Challenges", robots: { index: false } };

export default function ChallengesPage() {
  return <DailyChallengesWorkspace />;
}
