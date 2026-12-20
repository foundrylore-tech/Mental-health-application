import { ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ModerationDashboard } from "@/components/app/moderation-dashboard";
import { EmptyState } from "@/components/ui/empty-state";
import { requireUser } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Moderation",
  robots: { index: false, follow: false },
};

export default async function ModerationPage() {
  const current = await requireUser();
  const isAuthorized = current.access.role === "moderator" || current.access.role === "admin";

  if (!isAuthorized) {
    return (
      <div className="mx-auto w-full max-w-[672px] py-6">
        <EmptyState
          tone="sky"
          icon={<ShieldAlert />}
          title="Moderation access required"
          description="This safety review workspace is restricted to authorized Calma moderators and administrators."
          action={
            <Link
              href="/community"
              className="inline-flex min-h-11 items-center rounded-control bg-primary px-5 text-sm font-medium text-on-primary shadow-xs hover:bg-primary-hover"
            >
              Return to Community
            </Link>
          }
        />
      </div>
    );
  }

  return <ModerationDashboard viewerRole={current.access.role as "moderator" | "admin"} viewerHandle={current.profile.handle} />;
}
