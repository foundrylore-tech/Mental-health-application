import type { Metadata } from "next";
import { PlayHub } from "@/components/app/play-hub";

export const metadata: Metadata = { title: "Play", robots: { index: false } };

export default async function PlayPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const params = await searchParams;
  return <PlayHub initialTab={params.tab} />;
}
