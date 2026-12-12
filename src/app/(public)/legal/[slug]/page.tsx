import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { legalDocs, legalSlugs, type LegalDoc } from "@/content/legal";
import { formatVerifiedDate } from "@/lib/support-resources";

// Serves /legal/terms, /legal/privacy, /legal/community-guidelines, /legal/disclaimer (static, no DB).
export const dynamicParams = false;

export function generateStaticParams() {
  return legalSlugs.map((slug) => ({ slug }));
}

function getDoc(slug: string): LegalDoc | undefined {
  return legalSlugs.includes(slug as LegalDoc["slug"]) ? legalDocs[slug as LegalDoc["slug"]] : undefined;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const doc = getDoc((await params).slug);
  return doc ? { title: `${doc.title} (draft)`, description: doc.summary } : {};
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const doc = getDoc((await params).slug);
  if (!doc) notFound();

  return (
    <Container narrow className="py-10 sm:py-14">
      <PageHeader eyebrow="Draft" title={doc.title} description={doc.summary} />

      <Alert tone="warning" title="Draft — awaiting professional legal review" className="mb-8">
        This document is a working draft written for review. It is not final, not legally binding, and should not be
        read as a statement that Kalma complies with any law or regulation. Last drafted{" "}
        <time dateTime={doc.lastDrafted}>{formatVerifiedDate(doc.lastDrafted)}</time>.
      </Alert>

      <div className="flex flex-col gap-8">
        {doc.sections.map((section, index) => (
          <section key={section.heading} aria-labelledby={`section-${index}`}>
            <h2 id={`section-${index}`} className="font-display text-h3 font-medium">
              {index + 1}. {section.heading}
            </h2>
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph} className="mt-2 text-ink-soft">
                {paragraph}
              </p>
            ))}
            {section.bullets ? (
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-ink-soft marker:text-ink-faint">
                {section.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>
    </Container>
  );
}
