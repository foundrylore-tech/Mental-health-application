import type { Metadata } from "next";
import { AuthPlaceholder } from "@/components/marketing/auth-placeholder";

export const metadata: Metadata = { title: "Get started", robots: { index: false } };

export default function GetStartedPage() {
  return <AuthPlaceholder mode="get-started" />;
}
