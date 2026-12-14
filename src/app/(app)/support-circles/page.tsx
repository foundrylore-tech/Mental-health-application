import type { Metadata } from "next";
import { SupportCirclesDirectory } from "@/components/app/support-circles-directory";
import { requireUser } from "@/lib/auth/access";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Support Circles",
  robots: { index: false },
};

export default async function SupportCirclesPage() {
  const current = await requireUser();
  return <SupportCirclesDirectory viewerHandle={current.profile.handle} />;
}
