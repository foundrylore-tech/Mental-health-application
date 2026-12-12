import Link from "next/link";
import { Container } from "@/components/layout/container";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export function FinalCta() {
  return (
    <section aria-labelledby="cta-heading" className="py-16 sm:py-24">
      <Container narrow className="max-w-[calc(820px+4rem)]">
        <div className="relative overflow-hidden rounded-sheet bg-primary-soft px-6 py-12 text-center sm:px-12 sm:py-16">
          <div className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-apricot-soft opacity-80" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-12 -left-8 size-40 rounded-full bg-lavender-soft opacity-80" aria-hidden="true" />
          <div className="relative">
            <h2 id="cta-heading" className="font-display text-h1 font-medium text-primary-ink">
              There&apos;s no perfect time to start taking care of yourself.
            </h2>
            <p className="mx-auto mt-4 max-w-md text-lg text-primary-ink/90">Small steps are enough.</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/get-started" className={cn(buttonVariants({ size: "lg" }))}>
                Get started when you&apos;re ready
              </Link>
              <Link href="/preview/home" className={cn(buttonVariants({ variant: "secondary", size: "lg" }))}>
                Look around first
              </Link>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
