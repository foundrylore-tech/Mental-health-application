"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { WordmarkLink } from "@/components/layout/logo";
import { ThemeToggle, useThemePreference } from "@/components/layout/theme-menu";
import { UrgentHelp } from "@/components/layout/urgent-help";
import { buttonVariants } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/cn";
import { publicNav } from "@/lib/navigation";
import { setThemePreference, type ThemePreference } from "@/lib/theme";

export function SiteHeader() {
  const preference = useThemePreference();

  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-canvas/90 pt-safe backdrop-blur supports-[backdrop-filter]:bg-canvas/80">
      <Container className="flex min-h-16 flex-wrap items-center justify-between gap-1 sm:gap-3">
        <WordmarkLink className="-ml-1" />

        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {publicNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="inline-flex min-h-11 items-center rounded-control px-4 text-[0.9375rem] font-medium text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1.5">
          <UrgentHelp />
          <ThemeToggle className="hidden lg:inline-flex" />
          <Link href="/sign-in" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "hidden lg:inline-flex")}>
            Sign in
          </Link>
          <Link href="/get-started" className={cn(buttonVariants({ size: "sm" }), "hidden lg:inline-flex")}>
            Get started
          </Link>

          {/* Mobile / tablet menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label="Open menu" className="lg:hidden">
                <Menu aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64 lg:hidden">
              <DropdownMenuLabel>Explore</DropdownMenuLabel>
              {publicNav.map((item) => (
                <DropdownMenuItem key={item.href} asChild>
                  <Link href={item.href}>{item.label}</Link>
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem asChild>
                <Link href="/support">Support Center</Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/get-started" className="font-semibold text-primary-ink">
                  Get started
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/sign-in">Sign in</Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Appearance</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={preference}
                onValueChange={(value) => setThemePreference(value as ThemePreference)}
              >
                <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system">Match my device</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Container>
    </header>
  );
}
