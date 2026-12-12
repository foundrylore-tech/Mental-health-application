import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { LanternArt } from "./lantern-art";

export function Hero() {
  return (
    <section aria-labelledby="hero-heading" className="relative overflow-hidden">
      <Container className="grid items-center gap-10 pb-16 pt-10 sm:pt-14 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12 lg:pb-24 lg:pt-20">
        <div>
          <Badge tone="primary" className="mb-5">
            Peer support &amp; everyday wellness
          </Badge>
          <h1 id="hero-heading" className="font-display text-display font-medium text-ink">
            You don&apos;t have to pretend you&apos;re okay.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-soft sm:text-xl">
            A gentle space to share what you&apos;re feeling, find supportive connections, and make room for the little
            things that help you feel lighter.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/get-started" className={cn(buttonVariants({ size: "lg" }), "sm:min-w-44")}>
              Get started
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link href="/preview/home" className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "sm:min-w-44")}>
              Explore the preview
            </Link>
          </div>
          <p className="mt-5 max-w-md text-sm text-ink-faint">
            Kalma is in early development. Accounts aren&apos;t open yet, but you can look around the preview. It isn&apos;t
            therapy or a medical service.
          </p>
        </div>
        <LanternArt />
      </Container>
    </section>
  );
}
