/**
 * DRAFT legal & policy text for Kalma.
 * These are working drafts based on the Phase 1 principles. They have NOT been
 * reviewed by a lawyer and must not be treated as final or legally binding.
 */

export type LegalSection = { heading: string; paragraphs?: string[]; bullets?: string[] };

export type LegalDoc = {
  slug: "terms" | "privacy" | "community-guidelines" | "disclaimer";
  title: string;
  summary: string;
  lastDrafted: string; // ISO date
  sections: LegalSection[];
};

export const legalDocs: Record<LegalDoc["slug"], LegalDoc> = {
  terms: {
    slug: "terms",
    title: "Terms of Use",
    summary: "The ground rules for using Kalma, written in plain language.",
    lastDrafted: "2026-12-12",
    sections: [
      {
        heading: "What Kalma is",
        paragraphs: [
          "Kalma is a mental wellness and peer-support platform. It offers community spaces, self-care tools and information.",
          "Kalma is not a medical service. It does not diagnose, treat, or cure any condition, and it is not a substitute for professional care.",
        ],
      },
      {
        heading: "Who can use Kalma",
        paragraphs: [
          "Minimum age, parental-consent rules and eligibility will be decided with legal advice before launch. [To be completed after legal review.]",
        ],
      },
      {
        heading: "Your account and your name",
        bullets: [
          "You'll use a pseudonym. Please don't impersonate other people.",
          "You're responsible for keeping your sign-in details secure.",
          "One person, one account, unless we agree otherwise.",
        ],
      },
      {
        heading: "How we expect you to behave",
        paragraphs: ["Everyone using Kalma agrees to follow the Community Guidelines. In short: be kind, be honest, and look after each other."],
        bullets: [
          "No harassment, hate, threats, or pressure on others.",
          "No sharing other people's private information.",
          "No selling, advertising, or soliciting.",
          "No medical advice, diagnosis, or discouraging anyone from professional care.",
        ],
      },
      {
        heading: "Moderation",
        paragraphs: [
          "We may remove content, limit features, or suspend accounts that break the guidelines or put people at risk. Where reasonable, we'll explain why and describe how to appeal. [Appeals process to be defined.]",
        ],
      },
      {
        heading: "Peer support is not professional support",
        paragraphs: [
          "Community members and Support Circle participants are peers, not therapists or counsellors. Their words are personal experience, not professional advice.",
        ],
      },
      {
        heading: "Emergencies",
        paragraphs: [
          "Kalma is not monitored around the clock and cannot respond to emergencies. If you or someone else is in immediate danger, contact local emergency services. See our Support Center for verified contacts.",
        ],
      },
      {
        heading: "Changes and contact",
        paragraphs: [
          "We'll update these terms as Kalma grows and tell you about important changes. Contact details and governing law will be added after legal review.",
        ],
      },
    ],
  },
  privacy: {
    slug: "privacy",
    title: "Privacy Notice",
    summary: "How we intend to handle your information, with sensitive data in mind.",
    lastDrafted: "2026-12-12",
    sections: [
      {
        heading: "Our approach",
        paragraphs: [
          "Information about feelings and mental health is sensitive. Kalma aims to collect as little as possible, keep it protected, and give you control.",
          "This draft is being prepared with the Philippine Data Privacy Act of 2012 (Republic Act No. 10173) in mind. It has not yet been reviewed for compliance.",
        ],
      },
      {
        heading: "What we expect to collect",
        bullets: [
          "Account details: email or sign-in method, and a display name (pseudonym).",
          "What you choose to share: posts, replies, journal entries, and mood check-ins.",
          "Basic technical data needed to keep the service secure and working.",
        ],
      },
      {
        heading: "What stays private",
        bullets: [
          "Journal entries and mood history are private to you by default.",
          "Your real identity is never shown to other members.",
          "We do not plan to sell your personal data or use it for advertising.",
        ],
      },
      {
        heading: "Why we use information",
        bullets: [
          "To run Kalma and show you your own content.",
          "To keep the community safe (for example, reviewing reports).",
          "To improve the service, using de-identified information where possible.",
        ],
      },
      {
        heading: "Your rights",
        paragraphs: [
          "We intend to support the rights described in the Data Privacy Act, including access, correction, objection, deletion or blocking, and data portability, with in-app tools for export and deletion. [Final wording and procedures to be confirmed by counsel.]",
        ],
      },
      {
        heading: "Items awaiting review",
        bullets: [
          "Appointment and contact details of a Data Protection Officer.",
          "Lawful bases and consent flows for sensitive personal information.",
          "Retention periods, hosting location, and processors.",
          "Breach notification procedure.",
          "Privacy impact assessment.",
        ],
      },
    ],
  },
  "community-guidelines": {
    slug: "community-guidelines",
    title: "Community Guidelines",
    summary: "How we look after each other in Kalma.",
    lastDrafted: "2026-12-12",
    sections: [
      {
        heading: "Be kind first",
        paragraphs: ["Everyone here is dealing with something. Listen, respond with care, and assume good intent."],
      },
      {
        heading: "Share your own experience",
        bullets: [
          "Say “this is what helped me” instead of “you should”.",
          "Respect that every situation is different.",
          "It's okay to simply listen or say “I hear you”.",
        ],
      },
      {
        heading: "What we don't allow",
        bullets: [
          "Harassment, bullying, hate, or shaming.",
          "Diagnosing others or labeling their experience.",
          "Recommending, discouraging, or changing medication, or telling anyone to stop professional treatment.",
          "Content that encourages or details self-harm or suicide methods.",
          "Sharing someone else's private information, or asking for personal details.",
          "Requests for money, romantic or sexual contact, or moving conversations to private channels.",
        ],
      },
      {
        heading: "Content warnings",
        paragraphs: ["If you're writing about heavy topics, use a content warning so others can choose whether to read."],
      },
      {
        heading: "If someone may be in danger",
        paragraphs: [
          "Kalma can't respond to emergencies. If a post worries you, report it, and encourage the person to contact emergency services or a crisis line. We'll link verified resources.",
        ],
      },
      {
        heading: "Reporting and blocking",
        paragraphs: [
          "You'll be able to report content and block people at any time. Moderators will review reports. [Moderation workflow and response times to be defined and published honestly.]",
        ],
      },
    ],
  },
  disclaimer: {
    slug: "disclaimer",
    title: "Disclaimer",
    summary: "What Kalma is, and what it isn't.",
    lastDrafted: "2026-12-12",
    sections: [
      {
        heading: "Not medical advice",
        paragraphs: [
          "Kalma provides wellness tools, peer support and general information. It does not provide medical advice, diagnosis, therapy, or treatment, and it does not claim to cure or prevent any condition.",
        ],
      },
      {
        heading: "Peers are not professionals",
        paragraphs: ["Members, including moderators, are not acting as your healthcare provider unless explicitly stated and verified."],
      },
      {
        heading: "Not an emergency service",
        paragraphs: [
          "Kalma does not monitor your activity for emergencies and cannot dispatch help. If you're in immediate danger, contact local emergency services (in the Philippines, 911).",
        ],
      },
      {
        heading: "External resources",
        paragraphs: [
          "We link to third-party resources with their sources and the date we last checked them. Details can change; please confirm with the organisation directly.",
        ],
      },
      {
        heading: "Status of this document",
        paragraphs: ["This is a working draft that has not been reviewed by a legal professional."],
      },
    ],
  },
};

export const legalSlugs = Object.keys(legalDocs) as LegalDoc["slug"][];
