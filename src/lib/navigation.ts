import {
  BookHeart,
  Gamepad2,
  HeartHandshake,
  Home,
  LifeBuoy,
  MoreHorizontal,
  ShieldAlert,
  Sparkles,
  Users,
  Wind,
  type LucideIcon,
} from "lucide-react";

export type AppNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Path prefixes that should mark this item active. */
  match: string[];
};

export const primaryNav: AppNavItem[] = [
  { href: "/home", label: "Home", icon: Home, match: ["/home"] },
  { href: "/community", label: "Community", icon: Users, match: ["/community"] },
  { href: "/relax", label: "Relax", icon: Wind, match: ["/relax"] },
  { href: "/journal", label: "Journal", icon: BookHeart, match: ["/journal"] },
];

export const sidebarPrimaryNav: AppNavItem[] = [
  { href: "/home", label: "Home", icon: Home, match: ["/home"] },
  { href: "/community", label: "Community", icon: Users, match: ["/community"] },
  { href: "/support-circles", label: "Support Circles", icon: HeartHandshake, match: ["/support-circles"] },
  { href: "/relax", label: "Relax", icon: Wind, match: ["/relax"] },
  { href: "/journal", label: "Journal", icon: BookHeart, match: ["/journal"] },
];

export const moreNav: AppNavItem = {
  href: "/more",
  label: "More",
  icon: MoreHorizontal,
  match: ["/more"],
};

/** Mobile bottom bar: exactly five destinations. */
export const bottomNav: AppNavItem[] = [...primaryNav, moreNav];

export const sidebarSecondaryNav: AppNavItem[] = [
  { href: "/play", label: "Play", icon: Gamepad2, match: ["/play"] },
  { href: "/challenges", label: "Daily Challenges", icon: Sparkles, match: ["/challenges"] },
  { href: "/support", label: "Support Center", icon: LifeBuoy, match: ["/support"] },
];

export const moderationNav: AppNavItem = {
  href: "/moderation",
  label: "Moderation",
  icon: ShieldAlert,
  match: ["/moderation"],
};

export const BOTTOM_NAV_MORE_MATCHES = [
  "/more",
  "/mood",
  "/support-circles",
  "/play",
  "/challenges",
  "/support",
  "/moderation",
] as const;

export function isActive(pathname: string, item: AppNavItem) {
  return item.match.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function isBottomNavItemActive(pathname: string, item: AppNavItem) {
  if (item.href === moreNav.href) {
    return BOTTOM_NAV_MORE_MATCHES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  }
  return isActive(pathname, item);
}

export const publicNav = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#community", label: "Our community" },
  { href: "/#safety", label: "Safety" },
] as const;

export const footerNav = {
  Kalma: [
    { href: "/about", label: "About" },
    { href: "/#safety", label: "Safety" },
    { href: "/support", label: "Support Center" },
  ],
  Legal: [
    { href: "/legal/privacy", label: "Privacy" },
    { href: "/legal/terms", label: "Terms" },
    { href: "/legal/community-guidelines", label: "Community Guidelines" },
    { href: "/legal/disclaimer", label: "Disclaimer" },
  ],
} as const;
