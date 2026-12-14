import type { Metadata } from "next";
import { SupportCircleCreateForm } from "@/components/app/support-circle-create-form";
import { requireUser } from "@/lib/auth/access";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Start a Support Circle",
  robots: { index: false },
};

export default async function CreateSupportCirclePage() {
  const current = await requireUser();
  return <SupportCircleCreateForm viewerHandle={current.profile.handle} />;
}
