/**
 * Crisis & emergency contact data.
 *
 * RULES (do not relax without a documented verification process):
 *  1. A contact may only be `status: "verified"` if it is supported by a named,
 *     linkable source AND has a `lastVerified` date.
 *  2. Anything else must be `status: "pending"` with NO phone numbers.
 *  3. Never add availability hours/claims that the source does not state.
 *  4. Re-verify before launch and on a regular schedule (see docs).
 *
 * This file is plain data so the urgent pages work without a database.
 */

export type ResourceSource = { name: string; url: string };

export type ContactNumber = {
  /** Who/what the number applies to, e.g. "Globe / TM". */
  label: string;
  /** Number as displayed. */
  display: string;
  /** Digits for the tel: link. */
  tel: string;
};

export type VerifiedResource = {
  id: string;
  status: "verified";
  name: string;
  summary: string;
  numbers: ContactNumber[];
  /** Only what the cited source states. */
  availabilityNote?: string;
  sources: ResourceSource[];
  /** ISO date (YYYY-MM-DD) the listing was checked against the sources. */
  lastVerified: string;
};

export type PendingResource = {
  id: string;
  status: "pending";
  name: string;
  summary: string;
};

export type SupportResource = VerifiedResource | PendingResource;

export const emergencyServices: VerifiedResource = {
  id: "ph-911",
  status: "verified",
  name: "Emergency 911 (Philippines)",
  summary: "The national emergency number. Use it if you or someone else is in immediate danger.",
  numbers: [{ label: "National emergency number", display: "911", tel: "911" }],
  sources: [{ name: "Emergency 911 National Office — Emergency Hotline Numbers", url: "https://e911.gov.ph/emergency-hotline-numbers/" }],
  lastVerified: "2026-12-12",
};

export const crisisResources: SupportResource[] = [
  {
    id: "ncmh-crisis-hotline",
    status: "verified",
    name: "NCMH Crisis Hotline",
    summary:
      "Crisis hotline of the National Center for Mental Health (Department of Health). For when you need someone to talk to in a difficult moment.",
    numbers: [
      { label: "Nationwide", display: "1553", tel: "1553" },
      { label: "Toll-free (alternate)", display: "1800-1888-1553", tel: "180018881553" },
      { label: "Smart / TNT", display: "0919-057-1553", tel: "09190571553" },
      { label: "Globe / TM", display: "0917-899-8727", tel: "09178998727" },
      { label: "Globe / TM", display: "0966-351-4518", tel: "09663514518" },
    ],
    availabilityNote: "The Department of Health has described this hotline as open 24/7 (PIA, 28 October 2025).",
    sources: [
      { name: "National Center for Mental Health — Contact Us", url: "https://ncmh.gov.ph/contact-us/" },
      {
        name: "Philippine Information Agency — DOH: Mental health programs, crisis hotlines available",
        url: "https://pia.gov.ph/news/luzon/doh-mental-health-programs-crisis-hotlines-available-this-undas/",
      },
    ],
    lastVerified: "2026-12-12",
  },
  {
    id: "other-hotlines",
    status: "pending",
    name: "Other national and local hotlines",
    summary:
      "Additional hotlines (including nonprofit lines and city or barangay services) will be listed only after each one is verified against an official source.",
  },
];

export const professionalDirectory = {
  status: "pending" as const,
  summary:
    "A directory of licensed professionals and accredited services is being prepared. We will only list providers whose credentials and details we have been able to verify.",
};

export function formatVerifiedDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}
