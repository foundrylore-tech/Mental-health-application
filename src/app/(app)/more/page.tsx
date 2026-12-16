import { ChevronRight, Gamepad2, HeartHandshake, Info, LifeBuoy, ScrollText, ShieldAlert, ShieldCheck, Sparkles, FileText, Scale, Wind, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccountPrivacyControls } from "@/components/app/account-privacy-controls";
import { ThemeSelector } from "@/components/layout/theme-menu";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/access";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "More", robots: { index: false } };

const links: { href: string; label: string; note: string; icon: LucideIcon }[] = [
  { href: "/relax", label: "Relax", note: "Breathing, grounding, mindfulness, and soft sounds", icon: Wind },
  { href: "/play", label: "Play", note: "Calm memory match, pattern puzzles, coloring, and hobby prompts", icon: Gamepad2 },
  { href: "/challenges", label: "Daily Challenges", note: "One gentle optional idea at a time", icon: Sparkles },
  { href: "/support-circles", label: "Support Circles", note: "Small, topic-based peer groups (up to 12 peers)", icon: HeartHandshake },
  { href: "/support", label: "Support Center", note: "Help, resources and guidance", icon: LifeBuoy },
  { href: "/support/urgent", label: "Urgent help", note: "If you or someone else is in danger", icon: ShieldCheck },
  { href: "/about", label: "About Kalma", note: "What this is, and isn't", icon: Info },
  { href: "/legal/community-guidelines", label: "Community guidelines", note: "Draft", icon: ScrollText },
  { href: "/legal/privacy", label: "Privacy", note: "Draft", icon: ShieldCheck },
  { href: "/legal/terms", label: "Terms", note: "Draft", icon: FileText },
  { href: "/legal/disclaimer", label: "Disclaimer", note: "Draft", icon: Scale },
];

const later = [
  "Profile and display handle editing",
  "Granular notification preferences",
];

export default async function MorePage() {
  const current = await requireUser();
  const isModerator = current.access.role === "moderator" || current.access.role === "admin";

  return (
    <div className="mx-auto w-full max-w-[672px]">
      <PageHeader eyebrow="More" title="Settings & information" description="Make Kalma comfortable for you, manage your personal data, and find help any time." />

      <div className="flex flex-col gap-6">
        {isModerator ? (
          <Card as="section" aria-labelledby="moderation-heading" padding="sm">
            <h2 id="moderation-heading" className="px-3 pb-1 pt-2 text-h3 font-semibold">
              Community safety
            </h2>
            <Link href="/moderation" className="flex min-h-14 items-center gap-3 rounded-control px-3 hover:bg-sunken">
              <ShieldAlert className="size-5 shrink-0 text-sky" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Moderation dashboard</span>
                <span className="block text-sm text-ink-faint">Review community reports and safety actions</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
            </Link>
          </Card>
        ) : null}

        <Card as="section" aria-labelledby="appearance-heading">
          <CardTitle as="h2" id="appearance-heading">
            Appearance
          </CardTitle>
          <CardDescription className="mb-4 mt-1">
            Light by day, Evening by night, or follow your device. Your choice is remembered on this device.
          </CardDescription>
          <ThemeSelector />
        </Card>

        <AccountPrivacyControls handle={current.profile.handle} email={current.user.email ?? ""} />

        <Card as="section" aria-labelledby="help-heading" padding="sm">
          <h2 id="help-heading" className="px-3 pb-1 pt-2 text-h3 font-semibold">
            Help &amp; information
          </h2>
          <ul className="flex flex-col">
            {links.map(({ href, label, note, icon: Icon }) => (
              <li key={href}>
                <Link href={href} className="flex min-h-14 items-center gap-3 rounded-control px-3 hover:bg-sunken">
                  <Icon className="size-5 shrink-0 text-ink-soft" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{label}</span>
                    <span className="block text-sm text-ink-faint">{note}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card as="section" variant="sunken" aria-labelledby="later-heading">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="later-heading" className="text-lg">
              Coming in later updates
            </CardTitle>
            <Badge>Not available yet</Badge>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {later.map((item) => (
              <li key={item} className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm text-ink-soft">
                {item}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
