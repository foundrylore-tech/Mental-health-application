import { BadgeCheck, Clock, ExternalLink, Phone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatVerifiedDate, type SupportResource } from "@/lib/support-resources";

/** Renders one contact listing with source attribution and last-verified date. */
export function ResourceCard({ resource, headingLevel: Heading = "h3" }: { resource: SupportResource; headingLevel?: "h2" | "h3" }) {
  if (resource.status === "pending") {
    return (
      <Card variant="sunken" padding="md">
        <div className="flex flex-wrap items-center gap-2">
          <Heading className="text-lg font-semibold">{resource.name}</Heading>
          <Badge tone="warning">
            <Clock className="size-3.5" aria-hidden="true" />
            Pending verification
          </Badge>
        </div>
        <p className="mt-2 text-ink-soft">{resource.summary}</p>
      </Card>
    );
  }

  return (
    <Card padding="md">
      <div className="flex flex-wrap items-center gap-2">
        <Heading className="text-lg font-semibold">{resource.name}</Heading>
        <Badge tone="success">
          <BadgeCheck className="size-3.5" aria-hidden="true" />
          Source verified
        </Badge>
      </div>
      <p className="mt-2 text-ink-soft">{resource.summary}</p>

      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {resource.numbers.map((number) => (
          <li key={number.tel}>
            <a
              href={`tel:${number.tel}`}
              className="flex min-h-12 items-center gap-3 rounded-control border border-line-strong/50 bg-canvas px-4 hover:bg-sunken"
            >
              <Phone className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-sm text-ink-soft">{number.label}</span>
              <span className="font-semibold text-ink">{number.display}</span>
            </a>
          </li>
        ))}
      </ul>

      {resource.availabilityNote ? <p className="mt-3 text-sm text-ink-soft">{resource.availabilityNote}</p> : null}

      <div className="mt-4 border-t border-line pt-3 text-sm text-ink-faint">
        <p>
          Last checked: <time dateTime={resource.lastVerified}>{formatVerifiedDate(resource.lastVerified)}</time>
        </p>
        <p className="mt-1">Sources:</p>
        <ul className="mt-0.5 flex flex-col">
          {resource.sources.map((source) => (
            <li key={source.url}>
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-8 items-center gap-1 text-primary-ink underline underline-offset-4"
              >
                {source.name}
                <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
