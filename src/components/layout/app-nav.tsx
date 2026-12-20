"use client";

import { usePathname } from "next/navigation";
import { GuardedLink } from "./navigation-guard";
import {
  bottomNav,
  isActive,
  isBottomNavItemActive,
  moderationNav,
  moreNav,
  sidebarPrimaryNav,
  sidebarSecondaryNav,
  type AppNavItem,
} from "@/lib/navigation";
import { cn } from "@/lib/cn";

/** Fixed bottom navigation for phones and tablets (< 1024px). */
export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-safe backdrop-blur supports-[backdrop-filter]:bg-surface/85 lg:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5 px-1">
        {bottomNav.map((item) => {
          const active = isBottomNavItemActive(pathname, item);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <GuardedLink
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex min-h-16 flex-col items-center justify-center gap-1 rounded-control py-1.5 text-xs font-medium transition-colors",
                  active ? "font-bold text-primary-ink" : "text-ink-soft hover:text-ink",
                )}
              >
                <span
                  className={cn(
                    "flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200",
                    active ? "bg-primary text-on-primary" : "group-hover:bg-sunken",
                  )}
                >
                  <Icon className="size-[1.375rem]" strokeWidth={active ? 2.25 : 1.85} aria-hidden="true" />
                </span>
                {item.label}
              </GuardedLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function SidebarLink({ item, pathname }: { item: AppNavItem; pathname: string }) {
  const active = isActive(pathname, item);
  const Icon = item.icon;
  return (
    <GuardedLink
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-11 items-center gap-3 rounded-control px-3.5 text-[0.9375rem] font-medium transition-colors",
        active ? "bg-primary-soft font-bold text-primary-ink" : "text-ink-soft hover:bg-sunken hover:text-ink",
      )}
    >
      {active ? <span className="absolute left-0 top-3 h-5 w-1 rounded-r-full bg-primary" aria-hidden="true" /> : null}
      <Icon className="size-5 shrink-0" strokeWidth={active ? 2.25 : 1.85} aria-hidden="true" />
      {item.label}
    </GuardedLink>
  );
}

/** Left sidebar navigation for desktop (≥ 1024px). */
export function SidebarNav({ role = "member" }: { role?: "member" | "moderator" | "admin" }) {
  const pathname = usePathname();
  const isMod = role === "moderator" || role === "admin";
  const secondaryLinks = isMod ? [moderationNav, ...sidebarSecondaryNav, moreNav] : [...sidebarSecondaryNav, moreNav];

  return (
    <nav aria-label="Primary" className="flex flex-col gap-6">
      <ul className="flex flex-col gap-1">
        {sidebarPrimaryNav.map((item) => (
          <li key={item.href}>
            <SidebarLink item={item} pathname={pathname} />
          </li>
        ))}
      </ul>
      <div>
        <p className="mb-1.5 px-3.5 text-xs font-semibold uppercase tracking-wider text-ink-faint">Help &amp; account</p>
        <ul className="flex flex-col gap-1">
          {secondaryLinks.map((item) => (
            <li key={item.href}>
              <SidebarLink item={item} pathname={pathname} />
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
