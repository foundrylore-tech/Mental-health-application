import { FlaskConical } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { BottomNav, SidebarNav } from "./app-nav";
import { WordmarkLink } from "./logo";
import { ThemeMenu } from "./theme-menu";
import { UrgentHelp } from "./urgent-help";

/**
 * Responsive application shell.
 * - < 1024px: sticky top header (brand + urgent help + theme) and fixed bottom nav.
 * - ≥ 1024px: persistent left sidebar; content in a readable column. Max shell width 1120px.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <div className="mx-auto flex w-full max-w-[1120px]">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col justify-between border-r border-line px-4 py-6 lg:flex">
          <div className="flex flex-col gap-8 overflow-y-auto">
            <WordmarkLink href="/preview/home" className="px-2" />
            <SidebarNav />
          </div>
          <div className="flex flex-col gap-3">
            <UrgentHelp variant="block" />
            <div className="flex items-center gap-2 rounded-card border border-line bg-surface p-2 pr-1">
              <Link
                href="/more"
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-control px-1.5 hover:bg-sunken"
              >
                <Avatar name="Quiet Willow" tone="lavender" size="sm" decorative />
                <span className="min-w-0 leading-tight">
                  <span className="block truncate text-sm font-semibold text-ink">Quiet Willow</span>
                  <span className="block truncate text-xs text-ink-faint">Sample profile</span>
                </span>
              </Link>
              <ThemeMenu />
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile / tablet header */}
          <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-line bg-canvas/90 px-4 pt-safe backdrop-blur supports-[backdrop-filter]:bg-canvas/80 sm:px-6 lg:hidden">
            <div className="flex min-h-16 w-full items-center justify-between gap-2">
              <WordmarkLink href="/preview/home" className="-ml-1" />
              <div className="flex items-center gap-1">
                <UrgentHelp />
                <ThemeMenu />
              </div>
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="flex-1 px-4 pb-28 pt-5 outline-none sm:px-6 lg:px-8 lg:pb-16 lg:pt-8">
            <div className="mb-5 flex items-center gap-2 text-xs text-ink-faint">
              <Badge tone="neutral">
                <FlaskConical className="size-3.5" aria-hidden="true" />
                Development preview
              </Badge>
              <span>Sample content only. No account, nothing is saved.</span>
            </div>
            {children}
          </main>
        </div>
      </div>
      <BottomNav />
    </div>
  );
}
