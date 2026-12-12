import { LockKeyhole } from "lucide-react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";

/** Non-functional placeholder: authentication is a later phase, and we say so plainly. */
export function AuthPlaceholder({ mode }: { mode: "sign-in" | "get-started" }) {
  const isSignIn = mode === "sign-in";
  return (
    <Container narrow className="py-12 sm:py-20">
      <EmptyState
        icon={<LockKeyhole />}
        badge={<Badge tone="primary">Coming in a later phase</Badge>}
        title={isSignIn ? "Sign-in isn't open yet" : "Accounts aren't open yet"}
        description={
          isSignIn
            ? "We're still building Kalma, and accounts don't exist yet. There's nothing to sign in to. Thanks for your patience."
            : "We're building registration carefully, with privacy and safety in mind. For now, you can explore a preview and read how Kalma will work."
        }
        action={
          <>
            <Link href="/preview/home" className={cn(buttonVariants())}>
              Explore the preview
            </Link>
            <Link href="/support" className={cn(buttonVariants({ variant: "secondary" }))}>
              Support Center
            </Link>
          </>
        }
      />
    </Container>
  );
}
