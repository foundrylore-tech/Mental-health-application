import type { Metadata } from "next";
import { CommunityWorkspace } from "@/components/app/community-workspace";
import { requireUser } from "@/lib/auth/access";
import { hasPostGuidelinesConfirmation } from "@/lib/community/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Community",
  robots: { index: false, follow: false },
};

export default async function CommunityPage() {
  const current = await requireUser();
  const initialGuidelinesConfirmed = await hasPostGuidelinesConfirmation(current.supabase, current.user.id);

  return (
    <CommunityWorkspace
      viewerHandle={current.profile.handle}
      initialGuidelinesConfirmed={initialGuidelinesConfirmed}
    />
  );
}
