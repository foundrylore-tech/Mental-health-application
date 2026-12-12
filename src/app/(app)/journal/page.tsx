import { BookHeart } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/app/coming-soon";

export const metadata: Metadata = { title: "Journal", robots: { index: false } };

export default function JournalPage() {
  return (
    <ComingSoon
      eyebrow="Journal"
      title="Journal"
      tone="moss"
      description="A private space for your thoughts, only visible to you."
      icon={<BookHeart />}
      emptyTitle="Your journal isn't ready yet"
      emptyDescription="Entries and mood history need an account to stay private, so this arrives after sign-in is built."
      planned={[
        "Private reflections that only you can read",
        "Gratitude entries",
        "A gentle view of your mood history over time",
      ]}
    />
  );
}
