import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { requireUser } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const current = await requireUser();
  return (
    <AppShell handle={current.profile.handle} role={current.access.role}>
      {children}
    </AppShell>
  );
}
