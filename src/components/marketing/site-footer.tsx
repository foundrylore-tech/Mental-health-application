import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Wordmark } from "@/components/layout/logo";
import { footerNav } from "@/lib/navigation";

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-sunken">
      <Container className="py-12">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <Wordmark />
            <p className="mt-4 max-w-xs font-display text-lg text-ink-soft">
              A place where you don&apos;t have to pretend that everything is okay.
            </p>
          </div>
          {Object.entries(footerNav).map(([heading, links]) => (
            <nav key={heading} aria-label={heading}>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-ink-faint">{heading}</h2>
              <ul className="flex flex-col">
                {links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="inline-flex min-h-11 items-center text-[0.9375rem] text-ink-soft hover:text-ink hover:underline underline-offset-4">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-10 border-t border-line pt-6 text-sm text-ink-faint">
          <p className="max-w-3xl">
            Kalma is a wellness and peer-support project. It is not a medical service, does not provide diagnosis or
            treatment, and is not an emergency or crisis monitoring service. If you are in immediate danger, contact local
            emergency services (in the Philippines, call 911).
          </p>
          <p className="mt-3">© {new Date().getFullYear()} Kalma. Early development preview.</p>
        </div>
      </Container>
    </footer>
  );
}
