import { Compass } from "lucide-react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Wordmark } from "@/components/layout/logo";
import { UrgentHelp } from "@/components/layout/urgent-help";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";

export default function NotFound() {
  return (
    <>
      <header className="border-b border-line">
        <Container className="flex min-h-16 items-center justify-between">
          <Link href="/" aria-label="Kalma — home" className="inline-flex min-h-11 items-center">
            <Wordmark />
          </Link>
          <UrgentHelp />
        </Container>
      </header>
      <main id="main-content" tabIndex={-1} className="outline-none">
        <Container narrow className="py-16">
          <EmptyState
            icon={<Compass />}
            title="We couldn't find that page"
            description="The link may be old or mistyped. Nothing is wrong on your end."
            action={
              <>
                <Link href="/" className={cn(buttonVariants())}>
                  Go to the homepage
                </Link>
                <Link href="/support" className={cn(buttonVariants({ variant: "secondary" }))}>
                  Support Center
                </Link>
              </>
            }
          />
        </Container>
      </main>
    </>
  );
}
