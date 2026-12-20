import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { LagoonArt } from "./lantern-art";

export function Hero() {
  return (
    <section aria-labelledby="hero-heading" className="calma-hero relative overflow-hidden">
      <Container className="grid items-center gap-7 pb-10 pt-8 sm:pt-14 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12 lg:pb-24 lg:pt-20">
        <div>
          <Badge tone="primary" className="mb-5">
            Peer support &amp; everyday wellness
          </Badge>
          <h1 id="hero-heading" className="font-display text-display font-medium text-ink">
            You don&apos;t have to pretend <span className="text-primary-ink">you&apos;re okay.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-soft sm:text-xl">
            A gentle space to share what you&apos;re feeling, find supportive connections, and make room for the little
            things that help you feel lighter.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link href="/get-started" className={cn(buttonVariants({ size: "lg" }), "sm:min-w-44")}>
              Get started
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link href="/about" className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "sm:min-w-44")}>
              How Calma works
            </Link>
          </div>
          <p className="mt-5 max-w-md text-sm text-ink-faint">
            Calma is a peer support and personal wellness space. It is not therapy or a medical service.
          </p>
        </div>
        <LagoonArt />
      </Container>
    </section>
  );
}
