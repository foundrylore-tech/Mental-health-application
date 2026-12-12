import { Users } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/app/coming-soon";

export const metadata: Metadata = { title: "Community", robots: { index: false } };

export default function CommunityPage() {
  return (
    <ComingSoon
      eyebrow="Community"
      title="Community"
      tone="sky"
      description="Kind, moderated conversations with people who understand."
      icon={<Users />}
      emptyTitle="The community isn't open yet"
      emptyDescription="We're building it carefully, with reporting, blocking and content warnings in place before anyone posts."
      planned={[
        "Pseudonymous posts and replies",
        "Topic spaces for everyday struggles and small wins",
        "Reporting, blocking, and moderator review",
        "Content warnings for sensitive topics",
      ]}
    />
  );
}
