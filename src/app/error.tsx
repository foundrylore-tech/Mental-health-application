"use client";

import { CloudOff } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Container } from "@/components/layout/container";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Log only non-sensitive digest for diagnostics. Never expose raw error details.
    if (error.digest) {
      console.error("Application error boundary digest:", error.digest);
    }
  }, [error]);

  return (
    <main id="main-content" tabIndex={-1} className="outline-none">
      <Container narrow className="py-16">
        <EmptyState
          icon={<CloudOff />}
          tone="apricot"
          title="Something went wrong on our side"
          description="It isn't you. You can try again. If you need help right now, the Support Center works even when other things don't."
          action={
            <>
              <Button onClick={reset}>Try again</Button>
              <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent" }))}>
                Urgent help
              </Link>
            </>
          }
        />
      </Container>
    </main>
  );
}
