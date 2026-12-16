"use client";

import { ArrowLeft, HeartHandshake, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  CIRCLE_DEFAULT_CAPACITY,
  CIRCLE_DESCRIPTION_MAX_LENGTH,
  CIRCLE_GUIDELINES_MAX_LENGTH,
  CIRCLE_JOIN_POLICIES,
  CIRCLE_MAX_CAPACITY,
  CIRCLE_MIN_CAPACITY,
  CIRCLE_NAME_MAX_LENGTH,
  CIRCLE_THEME_TONES,
  CIRCLE_TOPICS,
  CIRCLE_VISIBILITIES,
  DEFAULT_CIRCLE_GUIDELINES,
  getCircleRetentionDisclosure,
  type CircleJoinPolicy,
  type CircleThemeTone,
  type CircleTopicSlug,
  type CircleVisibility,
} from "@/lib/support-circles/constants";
import { cn } from "@/lib/cn";

const TONE_LABELS: Record<CircleThemeTone, string> = {
  lavender: "Lavender calm",
  primary: "Warm sage",
  sky: "Soft sky",
  moss: "Quiet moss",
  apricot: "Gentle apricot",
};

export function SupportCircleCreateForm({ viewerHandle }: { viewerHandle: string }) {
  const router = useRouter();
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [topic, setTopic] = useState<CircleTopicSlug>("general-peer-support");
  const [description, setDescription] = useState("");
  const [guidelines, setGuidelines] = useState(DEFAULT_CIRCLE_GUIDELINES);
  const [visibility, setVisibility] = useState<CircleVisibility>("listed");
  const [joinPolicy, setJoinPolicy] = useState<CircleJoinPolicy>("approval");
  const [memberLimit, setMemberLimit] = useState<number>(CIRCLE_DEFAULT_CAPACITY);
  const [themeTone, setThemeTone] = useState<CircleThemeTone>("lavender");
  const [agreed, setAgreed] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleVisibilityChange(nextVis: CircleVisibility) {
    setVisibility(nextVis);
    if (nextVis === "private" || nextVis === "unlisted") {
      setJoinPolicy("invite_only");
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    if (!agreed) {
      setError("Please confirm the peer-support guidelines and privacy notice before creating a circle.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/support-circles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          guidelines,
          topic,
          visibility,
          joinPolicy: visibility === "private" || visibility === "unlisted" ? "invite_only" : joinPolicy,
          themeTone,
          memberLimit,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        circle?: { id?: string };
        error?: string;
      };

      if (!res.ok || !data.circle?.id) {
        setError(data.error || "Unable to create Support Circle right now.");
        setSubmitting(false);
        return;
      }

      toast({ tone: "success", title: "Support Circle created" });
      router.push(`/support-circles/${data.circle.id}`);
    } catch {
      setError("Network error while creating your Support Circle. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[720px]">
      <div className="mb-4">
        <Link
          href="/support-circles"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Support Circles
        </Link>
      </div>

      <PageHeader
        eyebrow={`New Support Circle · Owner: ${viewerHandle}`}
        title="Start a Support Circle"
        tone="lavender"
        description="Create a small, peer-led space (3 to 12 members) focused on one shared topic. Members can run one active circle at a time."
      />

      <Card as="section">
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          {error ? <Alert tone="error">{error}</Alert> : null}

          <div>
            <Input
              label="Circle name"
              hint="3–60 characters. Keep it welcoming; do not claim official Kalma staff status or clinical/medical care."
              maxLength={CIRCLE_NAME_MAX_LENGTH}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Evening Quiet Check-Ins"
              required
            />
            <div className="mt-1 flex justify-end text-xs tabular-nums text-ink-faint">
              {name.length} / {CIRCLE_NAME_MAX_LENGTH}
            </div>
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
            Topic
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value as CircleTopicSlug)}
              className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
            >
              {CIRCLE_TOPICS.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.label}
                </option>
              ))}
            </select>
            <span className="text-xs font-normal text-ink-faint">
              {CIRCLE_TOPICS.find((t) => t.slug === topic)?.description}
            </span>
          </label>

          <div>
            <Textarea
              label="What this circle is for"
              hint="20–500 characters describing the tone and shared focus."
              rows={4}
              maxLength={CIRCLE_DESCRIPTION_MAX_LENGTH}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="A gentle evening space to share one small thing from the day and encourage each other without advice-giving…"
              required
            />
            <div className="mt-1 flex justify-end text-xs tabular-nums text-ink-faint">
              {description.length} / {CIRCLE_DESCRIPTION_MAX_LENGTH}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
              Visibility
              <select
                value={visibility}
                onChange={(e) => handleVisibilityChange(e.target.value as CircleVisibility)}
                className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
              >
                {CIRCLE_VISIBILITIES.map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.label}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-ink-faint">
                {CIRCLE_VISIBILITIES.find((v) => v.value === visibility)?.description}
              </span>
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
              Join policy
              <select
                value={visibility === "private" || visibility === "unlisted" ? "invite_only" : joinPolicy}
                disabled={visibility === "private" || visibility === "unlisted"}
                onChange={(e) => setJoinPolicy(e.target.value as CircleJoinPolicy)}
                className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink disabled:opacity-60"
              >
                {CIRCLE_JOIN_POLICIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-ink-faint">
                {visibility === "private" || visibility === "unlisted"
                  ? "Private and unlisted circles are invite-only so access requires an invitation."
                  : CIRCLE_JOIN_POLICIES.find((p) => p.value === joinPolicy)?.description}
              </span>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
              Member capacity (max {CIRCLE_MAX_CAPACITY})
              <select
                value={memberLimit}
                onChange={(e) => setMemberLimit(Number(e.target.value))}
                className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
              >
                {Array.from(
                  { length: CIRCLE_MAX_CAPACITY - CIRCLE_MIN_CAPACITY + 1 },
                  (_, idx) => CIRCLE_MIN_CAPACITY + idx,
                ).map((n) => (
                  <option key={n} value={n}>
                    Up to {n} members{n === CIRCLE_DEFAULT_CAPACITY ? " (Recommended)" : ""}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-ink-faint">
                Includes you as the circle owner and any circle moderators.
              </span>
            </label>

            <fieldset className="flex flex-col gap-1.5">
              <legend className="text-sm font-semibold text-ink">Warm Lantern tone</legend>
              <div className="flex flex-wrap gap-2 pt-1">
                {CIRCLE_THEME_TONES.map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    aria-pressed={themeTone === tone}
                    onClick={() => setThemeTone(tone)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium transition-colors",
                      themeTone === tone
                        ? "border-lavender/50 bg-lavender-soft text-lavender-ink"
                        : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                    )}
                  >
                    {TONE_LABELS[tone]}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>

          <div>
            <Textarea
              label="Circle guidelines"
              hint="20–2,000 characters. Shown to peers before joining or posting."
              rows={4}
              maxLength={CIRCLE_GUIDELINES_MAX_LENGTH}
              value={guidelines}
              onChange={(e) => setGuidelines(e.target.value)}
              required
            />
          </div>

          <Alert tone="info" title="Peer-led support & retention notice">
            <p>
              As circle owner, you are a peer host—not a clinician or therapist. {getCircleRetentionDisclosure()}
            </p>
            <label className="mt-3 flex cursor-pointer items-start gap-3 font-medium">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-1 size-4 shrink-0 accent-primary"
              />
              <span>
                I understand that Support Circles are non-clinical peer spaces and agree to uphold Kalma&apos;s{" "}
                <Link href="/legal/community-guidelines" className="underline underline-offset-2">
                  Community Guidelines
                </Link>
                .
              </span>
            </label>
          </Alert>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <Link
              href="/support/urgent"
              className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-urgent-ink underline underline-offset-2"
            >
              <ShieldAlert className="size-4" aria-hidden="true" />
              Need urgent help?
            </Link>
            <div className="flex gap-2">
              <Link href="/support-circles" className="inline-flex min-h-11 items-center rounded-control px-4 text-sm font-medium text-ink-soft hover:bg-sunken">
                Cancel
              </Link>
              <Button type="submit" loading={submitting} disabled={!agreed}>
                <HeartHandshake className="size-4" aria-hidden="true" />
                Create Support Circle
              </Button>
            </div>
          </div>
        </form>
      </Card>
    </div>
  );
}
