"use client";

import {
  ArrowRight,
  Bell,
  Check,
  HeartHandshake,
  Lock,
  Mail,
  Plus,
  Search,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { getResponseErrorMessage } from "@/lib/http-error";
import {
  CIRCLE_TOPICS,
  getCircleRetentionDisclosure,
  getCircleTopicMeta,
  type CircleJoinPolicy,
  type CircleTopicSlug,
} from "@/lib/support-circles/constants";
import type {
  CircleNotificationDTO,
  SupportCircleSummaryDTO,
  ViewerCircleInvitationDTO,
} from "@/lib/support-circles/server";
import { AccountWarningsBanner } from "./account-warnings-banner";

function joinPolicyLabel(policy: CircleJoinPolicy): string {
  switch (policy) {
    case "open":
      return "Open to join";
    case "approval":
      return "Request approval";
    case "invite_only":
      return "Invite only";
  }
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function CircleCard({ circle }: { circle: SupportCircleSummaryDTO }) {
  const topicMeta = getCircleTopicMeta(circle.topic);
  const isArchived = Boolean(circle.archivedAt);
  const isActiveMember = circle.viewerStatus === "active";
  const isPending = circle.viewerStatus === "pending";

  return (
    <Card
      as="article"
      variant={isActiveMember ? "tinted" : "default"}
      tone={isActiveMember ? circle.themeTone : "neutral"}
      className="flex flex-col justify-between gap-4"
    >
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-medium text-ink-soft">
            {topicMeta?.label ?? circle.topic} · {joinPolicyLabel(circle.joinPolicy)}
          </p>
          <span
            className={cn(
              "text-xs font-semibold tabular-nums",
              circle.isFull && !isActiveMember ? "text-warning-ink" : "text-ink-soft",
            )}
          >
            {circle.memberCount} / {circle.memberLimit} members{circle.isFull ? " · Full" : ""}
          </span>
        </div>

        <h2 className="mt-2 font-display text-h3 font-medium text-ink">{circle.name}</h2>
        <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-ink-soft">{circle.description}</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3">
        <span className="text-xs text-ink-faint">
          {isArchived
            ? "Archived · Read-only"
            : isActiveMember
              ? circle.viewerRole === "owner"
                ? "You are the owner"
                : circle.viewerRole === "moderator"
                  ? "Circle moderator"
                  : "Joined member"
              : isPending
                ? "Request awaiting approval"
                : circle.isFull
                  ? "At capacity right now"
                  : "Peer-led group"}
        </span>

        <Link
          href={`/support-circles/${circle.id}`}
          className={cn(
            buttonVariants({
              variant: isActiveMember ? "primary" : "secondary",
              size: "sm",
            }),
          )}
        >
          {isActiveMember ? "Open circle" : isPending ? "View request" : "View circle"}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </Card>
  );
}

export function SupportCirclesDirectory({ viewerHandle }: { viewerHandle: string }) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"discover" | "mine" | "invites">("discover");

  const [directory, setDirectory] = useState<SupportCircleSummaryDTO[]>([]);
  const [myCircles, setMyCircles] = useState<SupportCircleSummaryDTO[]>([]);
  const [invitations, setInvitations] = useState<ViewerCircleInvitationDTO[]>([]);
  const [notifications, setNotifications] = useState<CircleNotificationDTO[]>([]);
  const [hasMore, setHasMore] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invitationsError, setInvitationsError] = useState<string | null>(null);

  const [selectedTopic, setSelectedTopic] = useState<CircleTopicSlug | "all">("all");
  const [selectedJoinPolicy, setSelectedJoinPolicy] = useState<CircleJoinPolicy | "all">("all");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  // Accept invitation modal (guidelines confirmation)
  const [acceptTarget, setAcceptTarget] = useState<ViewerCircleInvitationDTO | null>(null);
  const [acceptChecked, setAcceptChecked] = useState(false);
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(null);

  const fetchDirectory = useCallback(
    async (topic: CircleTopicSlug | "all", joinPolicy: CircleJoinPolicy | "all", search: string, offset = 0) => {
      const params = new URLSearchParams({
        limit: "20",
        offset: String(offset),
      });
      if (topic !== "all") params.set("topic", topic);
      if (joinPolicy !== "all") params.set("joinPolicy", joinPolicy);
      if (search.trim()) params.set("search", search.trim());

      const [dirRes, invRes] = await Promise.all([
        fetch(`/api/support-circles?${params.toString()}`),
        fetch("/api/support-circles/invitations"),
      ]);

      const dirJson = (await dirRes.json().catch(() => ({}))) as {
        directory?: SupportCircleSummaryDTO[];
        myCircles?: SupportCircleSummaryDTO[];
        notifications?: CircleNotificationDTO[];
        hasMore?: boolean;
        error?: string;
      };
      if (!dirRes.ok) {
        throw new Error(getResponseErrorMessage(dirRes, dirJson, "Unable to load Support Circles right now."));
      }

      const invJson = (await invRes.json().catch(() => ({}))) as {
        invitations?: ViewerCircleInvitationDTO[];
        notifications?: CircleNotificationDTO[];
        error?: string;
      };

      return {
        directory: dirJson.directory ?? [],
        myCircles: dirJson.myCircles ?? [],
        hasMore: Boolean(dirJson.hasMore),
        invitations: invRes.ok ? (invJson.invitations ?? []) : [],
        invitationsError: invRes.ok
          ? null
          : getResponseErrorMessage(invRes, invJson, "Unable to load your invitations right now."),
        notifications: invRes.ok ? (invJson.notifications ?? dirJson.notifications ?? []) : (dirJson.notifications ?? []),
      };
    },
    [],
  );

  const reloadAll = useCallback(
    async (offset = 0, append = false) => {
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
        setInvitationsError(null);
      }

      try {
        const res = await fetchDirectory(selectedTopic, selectedJoinPolicy, searchQuery, offset);
        setDirectory((prev) => (append ? [...prev, ...res.directory] : res.directory));
        setMyCircles(res.myCircles);
        setInvitations(res.invitations);
        setInvitationsError(res.invitationsError);
        setNotifications(res.notifications);
        setHasMore(res.hasMore);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unable to load Support Circles right now.";
        if (append) {
          toast({ tone: "error", title: "Could not load more circles", description: msg });
        } else {
          setError(msg);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [fetchDirectory, selectedJoinPolicy, selectedTopic, searchQuery, toast],
  );

  useEffect(() => {
    let active = true;
    fetchDirectory(selectedTopic, selectedJoinPolicy, searchQuery, 0)
      .then((res) => {
        if (!active) return;
        setDirectory(res.directory);
        setMyCircles(res.myCircles);
        setInvitations(res.invitations);
        setInvitationsError(res.invitationsError);
        setNotifications(res.notifications);
        setHasMore(res.hasMore);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load Support Circles right now.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchDirectory, selectedJoinPolicy, selectedTopic, searchQuery]);

  const unreadNotifications = notifications.filter((n) => !n.readAt);
  const pendingInvites = invitations.filter((inv) => inv.status === "pending");

  async function handleMarkNotificationsRead(notificationId?: string) {
    try {
      const res = await fetch("/api/support-circles/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_notifications_read",
          notificationId: notificationId ?? null,
        }),
      });
      if (!res.ok) return;
      const now = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (!notificationId || n.id === notificationId ? { ...n, readAt: n.readAt ?? now } : n)),
      );
    } catch {
      // Non-blocking notification read
    }
  }

  async function handleRespondInvite(
    invitation: ViewerCircleInvitationDTO,
    decision: "accept" | "decline",
    acceptGuidelines = false,
  ) {
    if (respondingInviteId) return;
    setRespondingInviteId(invitation.id);

    try {
      const res = await fetch("/api/support-circles/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invitationId: invitation.id,
          decision,
          acceptGuidelines,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not update invitation", description: data.error });
        setRespondingInviteId(null);
        return;
      }

      setAcceptTarget(null);
      setAcceptChecked(false);
      setRespondingInviteId(null);
      toast({
        tone: decision === "accept" ? "success" : "info",
        title: decision === "accept" ? `Joined ${invitation.circleName}` : "Invitation declined",
      });
      await reloadAll(0, false);
      if (decision === "accept") {
        setActiveTab("mine");
      }
    } catch {
      toast({ tone: "error", title: "Could not update invitation", description: "Please try again." });
      setRespondingInviteId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[960px]">
      <PageHeader
        eyebrow={`Support Circles · Signed in as ${viewerHandle}`}
        title="Support Circles"
        tone="lavender"
        description="Small, topic-focused peer groups (up to 12 members) where you can share ongoing encouragement privately with peers."
      >
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link href="/support-circles/create" className={buttonVariants({ size: "sm" })}>
            <Plus className="size-4" aria-hidden="true" />
            Create a circle
          </Link>
          <Link href="/support/urgent" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <ShieldAlert className="size-4 text-urgent" aria-hidden="true" />
            Urgent help
          </Link>
        </div>
      </PageHeader>

      <AccountWarningsBanner className="mb-5" />

      {unreadNotifications.length > 0 ? (
        <Card variant="tinted" tone="lavender" padding="sm" className="mb-5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-lavender-ink">
              <Bell className="size-4" aria-hidden="true" />
              Circle updates ({unreadNotifications.length})
            </div>
            <Button size="sm" variant="ghost" onClick={() => void handleMarkNotificationsRead()}>
              Mark all read
            </Button>
          </div>
          <ul className="mt-2 divide-y divide-lavender/20">
            {unreadNotifications.slice(0, 4).map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-1 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{item.title}</p>
                  <p className="text-xs text-ink-soft">{item.body}</p>
                </div>
                <div className="flex items-center gap-2">
                  {item.circleId ? (
                    <Link
                      href={`/support-circles/${item.circleId}`}
                      className="inline-flex min-h-11 items-center px-2 text-xs font-semibold text-lavender-ink underline underline-offset-2"
                    >
                      Open
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleMarkNotificationsRead(item.id)}
                    aria-label="Dismiss update"
                    className="inline-flex size-11 items-center justify-center rounded-full text-ink-faint hover:bg-surface/70 hover:text-ink"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "discover" | "mine" | "invites")}>
        <TabsList>
          <TabsTrigger value="discover">
            <Users className="mr-1.5 size-4" aria-hidden="true" />
            Discover circles
          </TabsTrigger>
          <TabsTrigger value="mine">
            <HeartHandshake className="mr-1.5 size-4" aria-hidden="true" />
            My circles ({myCircles.length})
          </TabsTrigger>
          <TabsTrigger value="invites">
            <Mail className="mr-1.5 size-4" aria-hidden="true" />
            Invitations{pendingInvites.length > 0 ? ` (${pendingInvites.length})` : ""}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="discover" className="mt-5">
          <div className="mb-5 flex flex-col gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSearchQuery(searchInput);
              }}
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <Input
                  label="Search Support Circles"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search circles by name or focus…"
                  maxLength={80}
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" variant="secondary">
                  <Search className="size-4" aria-hidden="true" />
                  Search
                </Button>
                {searchQuery ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSearchInput("");
                      setSearchQuery("");
                    }}
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
            </form>

            <div className="flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                aria-pressed={selectedTopic === "all"}
                onClick={() => setSelectedTopic("all")}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center rounded-control border px-3.5 text-sm font-medium transition-colors",
                  selectedTopic === "all"
                    ? "border-lavender/40 bg-lavender-soft text-lavender-ink"
                    : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                All topics
              </button>
              {CIRCLE_TOPICS.map((t) => {
                const active = selectedTopic === t.slug;
                return (
                  <button
                    key={t.slug}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedTopic(t.slug)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 items-center rounded-control border px-3.5 text-sm font-medium transition-colors",
                      active
                        ? "border-lavender/40 bg-lavender-soft text-lavender-ink"
                        : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                    )}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-ink-faint">Join policy:</span>
              {(
                [
                  { value: "all", label: "All listed" },
                  { value: "open", label: "Open to join" },
                  { value: "approval", label: "Request approval" },
                ] as const
              ).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={selectedJoinPolicy === item.value}
                  onClick={() => setSelectedJoinPolicy(item.value)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-control px-3 text-xs font-medium transition-colors",
                    selectedJoinPolicy === item.value
                      ? "bg-sunken text-ink"
                      : "text-ink-soft hover:bg-sunken hover:text-ink",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div role="status" aria-label="Loading support circles" className="grid gap-4 md:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <Card key={i} variant="flat">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="mt-3 h-6 w-52" />
                  <Skeleton className="mt-2 h-14 w-full" />
                </Card>
              ))}
            </div>
          ) : error ? (
            <Alert tone="error" title="Could not load Support Circles">
              <p>{error}</p>
              <div className="mt-3">
                <Button size="sm" variant="secondary" onClick={() => void reloadAll(0, false)}>
                  Try again
                </Button>
              </div>
            </Alert>
          ) : directory.length === 0 ? (
            <EmptyState
              tone="lavender"
              icon={<HeartHandshake />}
              title={
                selectedTopic === "all" && selectedJoinPolicy === "all" && !searchQuery
                  ? "No listed Support Circles yet"
                  : "No circles match your filters"
              }
              description={
                selectedTopic === "all" && selectedJoinPolicy === "all" && !searchQuery
                  ? "Support Circles are small peer-led spaces for up to 12 members. Start the first circle when you feel ready."
                  : "Try clearing a filter or start a new circle for this topic."
              }
              action={
                <>
                  {selectedTopic !== "all" || selectedJoinPolicy !== "all" || searchQuery ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSelectedTopic("all");
                        setSelectedJoinPolicy("all");
                        setSearchInput("");
                        setSearchQuery("");
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : null}
                  <Link href="/support-circles/create" className={buttonVariants()}>
                    Create a circle
                  </Link>
                </>
              }
            />
          ) : (
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                {directory.map((circle) => (
                  <CircleCard key={circle.id} circle={circle} />
                ))}
              </div>
              {hasMore ? (
                <div className="flex justify-center pt-2">
                  <Button variant="secondary" loading={loadingMore} onClick={() => void reloadAll(directory.length, true)}>
                    Load more circles
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>

        <TabsContent value="mine" className="mt-5">
          {myCircles.length === 0 ? (
            <EmptyState
              tone="lavender"
              icon={<Users />}
              title="You haven't joined a Support Circle yet"
              description="Join a listed circle from Discover, accept an invitation, or create one small group of your own."
              action={
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setActiveTab("discover")}>
                    Browse circles
                  </Button>
                  <Link href="/support-circles/create" className={buttonVariants()}>
                    Create a circle
                  </Link>
                </div>
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {myCircles.map((circle) => (
                <CircleCard key={circle.id} circle={circle} />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="invites" className="mt-5">
          {invitationsError ? (
            <Alert tone="error" title="Could not load invitations">
              <p>{invitationsError}</p>
              <div className="mt-3">
                <Button size="sm" variant="secondary" onClick={() => void reloadAll(0, false)}>
                  Try again
                </Button>
              </div>
            </Alert>
          ) : invitations.length === 0 ? (
            <EmptyState
              tone="lavender"
              icon={<Lock />}
              title="No Support Circle invitations"
              description="Private and invite-only circles send invitations to your pseudonym handle here. No emails or real names are shared."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {invitations.map((inv) => {
                const topicLabel = getCircleTopicMeta(inv.circleTopic)?.label ?? inv.circleTopic;
                const isPending = inv.status === "pending";
                return (
                  <Card key={inv.id} variant="flat" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink-soft">
                        {topicLabel} · Invited by {inv.inviterHandle}
                      </p>
                      <h2 className="mt-1 font-display text-h3 font-medium text-ink">{inv.circleName}</h2>
                      <p className="mt-1 text-xs text-ink-faint">
                        Status: <span className="font-medium capitalize text-ink-soft">{inv.status}</span> · Expires{" "}
                        {formatDate(inv.expiresAt)}
                        {inv.isFull && isPending ? " · Currently full" : ""}
                      </p>
                    </div>
                    {isPending ? (
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={respondingInviteId === inv.id}
                          onClick={() => void handleRespondInvite(inv, "decline")}
                        >
                          Decline
                        </Button>
                        <Button
                          size="sm"
                          disabled={inv.isFull || respondingInviteId === inv.id}
                          onClick={() => {
                            setAcceptTarget(inv);
                            setAcceptChecked(false);
                          }}
                        >
                          <Check className="size-4" aria-hidden="true" />
                          {inv.isFull ? "Circle is full" : "Review & join"}
                        </Button>
                      </div>
                    ) : null}
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Card variant="sunken" padding="md" className="mt-8">
        <p className="text-sm font-semibold text-ink">Peer support privacy &amp; safety</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Support Circles are peer spaces, not therapy or medical care. {getCircleRetentionDisclosure()}
        </p>
      </Card>

      <Dialog open={Boolean(acceptTarget)} onOpenChange={(open) => !open && setAcceptTarget(null)}>
        <DialogContent
          title={acceptTarget ? `Join ${acceptTarget.circleName}` : "Join Support Circle"}
          description="Please confirm the privacy and safety reminders before entering this circle."
        >
          <div className="flex flex-col gap-4">
            <Alert tone="info" title="What stays inside">
              <p>
                Circle posts and replies are visible only to active members of this circle.{" "}
                {getCircleRetentionDisclosure()}
              </p>
            </Alert>
            <label className="flex cursor-pointer items-start gap-3 rounded-card border border-line bg-sunken p-3.5 text-sm font-medium text-ink">
              <input
                type="checkbox"
                checked={acceptChecked}
                onChange={(e) => setAcceptChecked(e.target.checked)}
                className="mt-1 size-4 shrink-0 accent-primary"
              />
              <span>
                I understand that this is peer support (not clinical care) and agree to follow Calma&apos;s{" "}
                <Link href="/legal/community-guidelines" className="underline underline-offset-2">
                  Community Guidelines
                </Link>{" "}
                and this circle&apos;s norms.
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setAcceptTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={!acceptChecked}
                loading={Boolean(acceptTarget && respondingInviteId === acceptTarget.id)}
                onClick={() => {
                  if (acceptTarget) void handleRespondInvite(acceptTarget, "accept", true);
                }}
              >
                Join circle
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
