import type { Metadata } from "next";
import { SoundscapePlayer } from "@/components/app/soundscape-player";

export const metadata: Metadata = { title: "Soft Sounds", robots: { index: false } };

export default async function SoundsPage({
  searchParams,
}: {
  searchParams: Promise<{ sound?: string }>;
}) {
  const params = await searchParams;
  return <SoundscapePlayer initialSound={params.sound} />;
}
