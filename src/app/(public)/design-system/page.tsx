import type { Metadata } from "next";
import { ComponentGallery } from "@/components/design-system/gallery";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

const surfaces = [
  ["canvas", "bg-canvas"],
  ["surface", "bg-surface"],
  ["sunken", "bg-sunken"],
  ["raised", "bg-raised"],
  ["line", "bg-line"],
  ["ink", "bg-ink"],
  ["ink-soft", "bg-ink-soft"],
  ["ink-faint", "bg-ink-faint"],
] as const;

const brand = [
  ["primary", "bg-primary"],
  ["primary-soft", "bg-primary-soft"],
  ["lavender", "bg-lavender"],
  ["lavender-soft", "bg-lavender-soft"],
  ["apricot", "bg-apricot"],
  ["apricot-soft", "bg-apricot-soft"],
  ["sky", "bg-sky"],
  ["sky-soft", "bg-sky-soft"],
  ["moss", "bg-moss"],
  ["moss-soft", "bg-moss-soft"],
] as const;

const status = [
  ["success", "bg-success"],
  ["warning", "bg-warning"],
  ["error", "bg-error"],
  ["urgent (reserved)", "bg-urgent"],
] as const;

function Swatches({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
      {items.map(([name, className]) => (
        <li key={name} className="rounded-card border border-line bg-surface p-2">
          <div className={`h-14 rounded-control border border-line ${className}`} />
          <p className="mt-2 px-1 text-sm font-medium">{name}</p>
          <p className="px-1 font-mono text-xs text-ink-faint">{className}</p>
        </li>
      ))}
    </ul>
  );
}

export default function DesignSystemPage() {
  return (
    <Container className="py-10 sm:py-14">
      <PageHeader
        eyebrow="Developer reference"
        title="Calma design system"
        description="Tokens and components for the Lagoon & Sunrise palette. Switch the theme from the header to check both modes."
      />

      <div className="grid gap-12">
        <section aria-labelledby="ds-colors">
          <h2 id="ds-colors" className="mb-4 font-display text-h2 font-medium">
            Color tokens
          </h2>
          <div className="grid gap-6">
            <Swatches items={surfaces} />
            <Swatches items={brand} />
            <Swatches items={status} />
          </div>
        </section>

        <section aria-labelledby="ds-type">
          <h2 id="ds-type" className="mb-4 font-display text-h2 font-medium">
            Typography
          </h2>
          <div className="grid gap-4 rounded-card border border-line bg-surface p-6">
            <p className="font-display text-display font-medium">Display · Fraunces</p>
            <p className="font-display text-h1 font-medium">Heading 1 · Fraunces</p>
            <p className="font-display text-h2 font-medium">Heading 2 · Fraunces</p>
            <p className="text-h3 font-semibold">Heading 3 · Inter semibold</p>
            <p className="text-base">Body 16px · Inter. Calm, readable text with generous line height for small screens.</p>
            <p className="text-sm text-ink-soft">Small 14px · secondary information</p>
            <p className="text-xs text-ink-faint">Caption 12px · metadata</p>
          </div>
        </section>

        <section aria-labelledby="ds-shape">
          <h2 id="ds-shape" className="mb-4 font-display text-h2 font-medium">
            Radii &amp; shadows
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ["rounded-control · 12px", "rounded-control shadow-xs"],
              ["rounded-card · 20px", "rounded-card shadow-card"],
              ["rounded-sheet · 24px", "rounded-sheet shadow-lift"],
              ["rounded-full · pill", "rounded-full shadow-xs"],
            ].map(([label, cls]) => (
              <div key={label} className={`flex h-24 items-center justify-center border border-line bg-surface p-3 text-center text-sm ${cls}`}>
                {label}
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-ink-soft">Spacing follows a 4px base scale (Tailwind default, 0.25rem steps).</p>
        </section>

        <section aria-labelledby="ds-components">
          <h2 id="ds-components" className="mb-4 font-display text-h2 font-medium">
            Components
          </h2>
          <ComponentGallery />
        </section>
      </div>
    </Container>
  );
}
