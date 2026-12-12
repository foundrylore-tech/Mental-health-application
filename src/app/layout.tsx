import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/fraunces";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";
import { themeInitScript } from "@/lib/theme-script";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "Kalma — You don't have to pretend you're okay",
    template: "%s · Kalma",
  },
  description:
    "Kalma is a gentle mental wellness and peer-support space to share what you're feeling, find supportive connections, and make room for the little things that help you feel lighter. Not a medical service.",
  applicationName: "Kalma",
  openGraph: {
    title: "Kalma — You don't have to pretend you're okay",
    description: "A gentle space to share what you're feeling and find supportive connections.",
    siteName: "Kalma",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF7F2" },
    { media: "(prefers-color-scheme: dark)", color: "#17161C" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: the pre-paint script adds the `dark` class before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script id="kalma-theme-init">{themeInitScript}</script>
      </head>
      <body>
        <a
          href="#main-content"
          className="sr-only z-[70] rounded-control bg-primary px-4 py-3 font-medium text-on-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Skip to main content
        </a>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
