import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SupportCircleWorkspace } from "@/components/app/support-circle-workspace";
import { requireUser } from "@/lib/auth/access";
import { isValidUuid } from "@/lib/community/constants";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Support Circle",
  robots: { index: false },
};

export default async function SupportCircleDetailPage({
  params,
}: {
  params: Promise<{ circleId: string }>;
}) {
  const current = await requireUser();
  const { circleId } = await params;

  if (!isValidUuid(circleId)) {
    notFound();
  }

  return (
    <SupportCircleWorkspace
      circleId={circleId.trim()}
      viewerHandle={current.profile.handle}
    />
  );
}
