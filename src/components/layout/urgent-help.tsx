"use client";

import { ArrowRight, LifeBuoy, Phone, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { BottomSheet, BottomSheetClose, BottomSheetContent, BottomSheetTrigger } from "@/components/ui/bottom-sheet";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { crisisResources, emergencyServices, formatVerifiedDate } from "@/lib/support-resources";
import { useNavigationGuard } from "./navigation-guard";

type UrgentHelpProps = {
  /** "pill" = compact header control. "block" = full-width sidebar control. */
  variant?: "pill" | "block";
  className?: string;
};

/**
 * Persistent "Need help now?" control. Opens an accessible modal sheet with
 * verified emergency contacts and an honest statement of what Calma is NOT.
 * Contact data comes from `lib/support-resources.ts` (no database).
 */
export function UrgentHelp({ variant = "pill", className }: UrgentHelpProps) {
  const verified = crisisResources.filter((resource) => resource.status === "verified");
  const { hasUnsavedChanges } = useNavigationGuard();

  return (
    <BottomSheet>
      <BottomSheetTrigger
        className={cn(
          buttonVariants({ variant: "urgent", size: variant === "block" ? "md" : "sm", fullWidth: variant === "block" }),
          variant === "pill" && "min-h-11 rounded-full px-2.5 text-xs sm:text-sm sm:px-4 lg:min-h-10 lg:h-10",
          className,
        )}
      >
        <LifeBuoy aria-hidden="true" className={variant === "pill" ? "max-[360px]:hidden" : undefined} />
        Need help now?
      </BottomSheetTrigger>

      <BottomSheetContent
        title="Need help right now?"
        description="You deserve support. Here is where to turn, starting with the most urgent."
      >
        <div className="flex flex-col gap-4">
          <section aria-labelledby="urgent-danger" className="rounded-card border border-urgent/35 bg-urgent-soft p-4">
            <h3 id="urgent-danger" className="flex items-center gap-2 font-semibold text-urgent-ink">
              <ShieldAlert className="size-5" aria-hidden="true" />
              In immediate danger?
            </h3>
            <p className="mt-1.5 text-[0.9375rem] text-urgent-ink">
              If you or someone else may be harmed in the next few moments, contact local emergency services now. In the
              Philippines, call 911.
            </p>
            <a
              href={`tel:${emergencyServices.numbers[0].tel}`}
              className={cn(
                buttonVariants({ size: "lg", fullWidth: true }),
                "mt-3 bg-urgent text-on-urgent hover:bg-urgent hover:brightness-95",
              )}
            >
              <Phone aria-hidden="true" />
              Call 911
            </a>
          </section>

          {verified.map((resource) =>
            resource.status === "verified" ? (
              <section key={resource.id} aria-labelledby={`sheet-${resource.id}`} className="rounded-card border border-line bg-surface p-4">
                <h3 id={`sheet-${resource.id}`} className="font-semibold text-ink">
                  {resource.name}
                </h3>
                <p className="mt-1 text-[0.9375rem] text-ink-soft">{resource.summary}</p>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {resource.numbers.map((number) => (
                    <li key={number.tel}>
                      <a
                        href={`tel:${number.tel}`}
                        className="flex min-h-11 items-center justify-between gap-3 rounded-control border border-line-strong/50 bg-canvas px-3.5 text-sm hover:bg-sunken"
                      >
                        <span className="text-ink-soft">{number.label}</span>
                        <span className="font-semibold text-ink">{number.display}</span>
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-ink-faint">
                  Source: National Center for Mental Health / DOH. Last checked {formatVerifiedDate(resource.lastVerified)}.
                  Check with your mobile network about call charges.
                </p>
              </section>
            ) : null,
          )}

          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
            <Badge tone="neutral">Pending verification</Badge>
            More hotlines will be added only once each one is verified.
          </div>

          <div className="rounded-card bg-sunken p-4 text-sm text-ink-soft">
            <p className="font-semibold text-ink">About Calma</p>
            <p className="mt-1">
              Calma is a peer-support and wellness app. It is <strong className="font-semibold text-ink">not an emergency or crisis
              monitoring service</strong>, no one is watching your activity here, and we cannot send help to you.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <BottomSheetClose asChild>
              <Link
                href="/support"
                target={hasUnsavedChanges ? "_blank" : undefined}
                rel={hasUnsavedChanges ? "noopener noreferrer" : undefined}
                className={cn(buttonVariants({ variant: "secondary", fullWidth: true }))}
              >
                Open the Support Center
                {hasUnsavedChanges && <span className="sr-only"> (opens in a new tab so your journal draft stays open)</span>}
                <ArrowRight aria-hidden="true" />
              </Link>
            </BottomSheetClose>
            <BottomSheetClose asChild>
              <Link
                href="/support/urgent"
                target={hasUnsavedChanges ? "_blank" : undefined}
                rel={hasUnsavedChanges ? "noopener noreferrer" : undefined}
                className={cn(buttonVariants({ variant: "ghost", fullWidth: true }))}
              >
                Full urgent-help page
                {hasUnsavedChanges && <span className="sr-only"> (opens in a new tab so your journal draft stays open)</span>}
              </Link>
            </BottomSheetClose>
          </div>
        </div>
      </BottomSheetContent>
    </BottomSheet>
  );
}
