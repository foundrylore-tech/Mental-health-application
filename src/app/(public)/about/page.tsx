import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";

export const metadata: Metadata = {
  title: "About",
  description: "What Kalma is, why it exists, and what it is not.",
};

export default function AboutPage() {
  return (
    <Container narrow className="py-10 sm:py-14">
      <PageHeader
        eyebrow="About Kalma"
        title="A place where you don't have to pretend that everything is okay."
      />
      <div className="flex flex-col gap-5 text-lg leading-relaxed text-ink-soft">
        <p>
          Kalma is a mental wellness and peer-support space for people dealing with anxiety, low mood, stress, loneliness,
          exhaustion, or just a hard stretch of life. It brings together honest conversation, gentle activities, and
          private self-reflection, in a calm place that is built to feel safe.
        </p>
        <p>
          We are building it in careful stages, starting with the foundations: a design people can use comfortably,
          safety and privacy principles, and clear routes to professional and emergency help.
        </p>
      </div>
      <Alert tone="info" title="What Kalma is not" className="mt-8">
        Kalma isn&apos;t a medical or therapy service, doesn&apos;t diagnose or treat conditions, and isn&apos;t an emergency
        service. Need help now? See the <Link href="/support/urgent">urgent help page</Link>.
      </Alert>
    </Container>
  );
}
