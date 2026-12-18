import type { Metadata } from "next";
import { JournalWorkspace } from "@/components/app/journal-workspace";
import { requireUser } from "@/lib/auth/access";
import { hasJournalEncryptionConfig } from "@/lib/crypto/journal-encryption";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Journal",
  robots: { index: false, follow: false },
};

export default async function JournalPage() {
  const current = await requireUser();
  const encryptionConfigured = hasJournalEncryptionConfig();

  return <JournalWorkspace key={current.user.id} encryptionConfigured={encryptionConfigured} />;
}
