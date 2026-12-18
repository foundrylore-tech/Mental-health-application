"use client";

import {
  ArrowLeft,
  BookOpen,
  Flag,
  Lock,
  LogOut,
  MessageSquare,
  Send,
  Shield,
  ShieldAlert,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { getResponseErrorMessage } from "@/lib/http-error";
import type { CommunityPostType } from "@/lib/community/constants";
import {
  CIRCLE_CONTENT_WARNING_MAX_LENGTH,
  CIRCLE_POST_MAX_LENGTH,
  CIRCLE_POST_TYPES,
  getCircleRetentionDisclosure,
  getCircleTopicMeta,
} from "@/lib/support-circles/constants";
import type {
  CircleInvitationManagerDTO,
  CircleMemberDTO,
  CirclePendingRequestDTO,
  CirclePostDTO,
  SupportCircleDetailDTO,
} from "@/lib/support-circles/server";
import { AccountWarningsBanner } from "./account-warnings-banner";
import { ConfirmActionDialog } from "./community-dialogs";
import { CircleReportDialog, type CircleReportTarget } from "./support-circle-dialogs";
import { SupportCircleMembersPanel } from "./support-circle-members-panel";
import { SupportCircleModerationPanel } from "./support-circle-moderation-panel";
import { SupportCirclePostCard } from "./support-circle-post-card";

const PAGE_SIZE = 15;

export function SupportCircleWorkspace({
  circleId,
  viewerHandle,
}: {
  circleId: string;
  viewerHandle: string;
}) {
  const { toast } = useToast();

  const [circle, setCircle] = useState<SupportCircleDetailDTO | null>(null);
  const [posts, setPosts] = useState<CirclePostDTO[]>([]);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [members, setMembers] = useState<CircleMemberDTO[]>([]);
  const [pendingRequests, setPendingRequests] = useState<CirclePendingRequestDTO[]>([]);
  const [pendingInvitations, setPendingInvitations] = useState<CircleInvitationManagerDTO[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"discussions" | "members" | "guidelines" | "moderation">(
    "discussions",
  );
  const [selectedPostType, setSelectedPostType] = useState<CommunityPostType | "all">("all");

  // Join gate state
  const [joinGuidelinesChecked, setJoinGuidelinesChecked] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Composer state
  const [newPostType, setNewPostType] = useState<CommunityPostType>("discussion");
  const [newPostContent, setNewPostContent] = useState("");
  const [useContentWarning, setUseContentWarning] = useState(false);
  const [newWarning, setNewWarning] = useState("");
  const [reacceptChecked, setReacceptChecked] = useState(false);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);

  // Dialogs
  const [reportTarget, setReportTarget] = useState<CircleReportTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CirclePostDTO | null>(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const fetchCircleBundle = useCallback(
    async (postTypeFilter: CommunityPostType | "all") => {
      const detailRes = await fetch(`/api/support-circles/${encodeURIComponent(circleId)}`);
      const detailJson = (await detailRes.json().catch(() => ({}))) as {
        circle?: SupportCircleDetailDTO;
        error?: string;
      };
      if (!detailRes.ok || !detailJson.circle) {
        throw new Error(getResponseErrorMessage(detailRes, detailJson, "Support circle not found or unavailable."));
      }

      const detail = detailJson.circle;
      if (detail.viewerStatus !== "active") {
        return {
          circle: detail,
          posts: [] as CirclePostDTO[],
          hasMorePosts: false,
          postsError: null as string | null,
          members: [] as CircleMemberDTO[],
          pendingRequests: [] as CirclePendingRequestDTO[],
          pendingInvitations: [] as CircleInvitationManagerDTO[],
          membersError: null as string | null,
        };
      }

      const postParams = new URLSearchParams({ limit: String(PAGE_SIZE), offset: "0" });
      if (postTypeFilter !== "all") postParams.set("postType", postTypeFilter);

      const [postsRes, membersRes] = await Promise.all([
        fetch(`/api/support-circles/${encodeURIComponent(circleId)}/posts?${postParams.toString()}`),
        fetch(`/api/support-circles/${encodeURIComponent(circleId)}/membership`),
      ]);

      const postsJson = (await postsRes.json().catch(() => ({}))) as {
        posts?: CirclePostDTO[];
        hasMore?: boolean;
        error?: string;
      };
      const membersJson = (await membersRes.json().catch(() => ({}))) as {
        members?: CircleMemberDTO[];
        pendingRequests?: CirclePendingRequestDTO[];
        pendingInvitations?: CircleInvitationManagerDTO[];
        error?: string;
      };

      return {
        circle: detail,
        posts: postsRes.ok ? (postsJson.posts ?? []) : [],
        hasMorePosts: postsRes.ok ? Boolean(postsJson.hasMore) : false,
        postsError: postsRes.ok
          ? null
          : getResponseErrorMessage(postsRes, postsJson, "Unable to load circle discussions right now."),
        members: membersRes.ok ? (membersJson.members ?? []) : [],
        pendingRequests: membersRes.ok ? (membersJson.pendingRequests ?? []) : [],
        pendingInvitations: membersRes.ok ? (membersJson.pendingInvitations ?? []) : [],
        membersError: membersRes.ok
          ? null
          : getResponseErrorMessage(membersRes, membersJson, "Unable to load circle members right now."),
      };
    },
    [circleId],
  );

  const reloadAll = useCallback(async () => {
    setError(null);
    try {
      const bundle = await fetchCircleBundle(selectedPostType);
      setCircle(bundle.circle);
      setPosts(bundle.posts);
      setHasMorePosts(bundle.hasMorePosts);
      setPostsError(bundle.postsError);
      setMembers(bundle.members);
      setPendingRequests(bundle.pendingRequests);
      setPendingInvitations(bundle.pendingInvitations);
      setMembersError(bundle.membersError);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load this Support Circle.");
    } finally {
      setLoading(false);
    }
  }, [fetchCircleBundle, selectedPostType]);

  useEffect(() => {
    let active = true;
    fetchCircleBundle(selectedPostType)
      .then((bundle) => {
        if (!active) return;
        setCircle(bundle.circle);
        setPosts(bundle.posts);
        setHasMorePosts(bundle.hasMorePosts);
        setPostsError(bundle.postsError);
        setMembers(bundle.members);
        setPendingRequests(bundle.pendingRequests);
        setPendingInvitations(bundle.pendingInvitations);
        setMembersError(bundle.membersError);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load this Support Circle.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchCircleBundle, selectedPostType]);

  async function handleJoinCircle() {
    if (!circle || !joinGuidelinesChecked || joining) return;
    setJoining(true);
    setJoinError(null);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}/membership`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acceptGuidelines: true }),
      });
      const data = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      if (!res.ok) {
        setJoinError(getResponseErrorMessage(res, data, "Could not join this Support Circle."));
        setJoining(false);
        return;
      }
      setJoining(false);
      toast({
        tone: "success",
        title: data.status === "pending" ? "Join request sent" : `Welcome to ${circle.name}`,
        description:
          data.status === "pending"
            ? "A circle owner or moderator will review your request."
            : "You can now read and share in circle discussions.",
      });
      await reloadAll();
    } catch {
      setJoinError("Network error while sending membership request.");
      setJoining(false);
    }
  }

  async function handleCreatePost(event: FormEvent) {
    event.preventDefault();
    if (!circle || !newPostContent.trim() || posting) return;

    const needsGuidelinesConfirm = !circle.viewerGuidelinesAccepted;
    if (needsGuidelinesConfirm && !reacceptChecked) {
      setPostError("Please confirm the updated circle guidelines before posting.");
      return;
    }

    setPosting(true);
    setPostError(null);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postType: newPostType,
          content: newPostContent,
          contentWarning: useContentWarning && newWarning.trim() ? newWarning.trim() : null,
          acceptGuidelines: needsGuidelinesConfirm ? true : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { post?: CirclePostDTO; error?: string };
      if (!res.ok || !data.post) {
        setPostError(getResponseErrorMessage(res, data, "Unable to publish post right now."));
        setPosting(false);
        return;
      }

      setPosts((prev) => [data.post!, ...prev]);
      setNewPostContent("");
      setUseContentWarning(false);
      setNewWarning("");
      setReacceptChecked(false);
      setPosting(false);
      if (needsGuidelinesConfirm) {
        setCircle((prev) => (prev ? { ...prev, viewerGuidelinesAccepted: true } : prev));
      }
      toast({ tone: "success", title: "Shared with your circle" });
    } catch {
      setPostError("Network error while posting.");
      setPosting(false);
    }
  }

  async function handleLoadMorePosts() {
    if (!circle || loadingMorePosts) return;
    setLoadingMorePosts(true);
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(posts.length),
      });
      if (selectedPostType !== "all") params.set("postType", selectedPostType);
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}/posts?${params.toString()}`);
      const data = (await res.json().catch(() => ({}))) as {
        posts?: CirclePostDTO[];
        hasMore?: boolean;
        error?: string;
      };
      if (!res.ok) {
        toast({
          tone: "error",
          title: "Could not load earlier posts",
          description: getResponseErrorMessage(res, data, "Please try again in a moment."),
        });
        return;
      }
      setPosts((prev) => [...prev, ...(data.posts ?? [])]);
      setHasMorePosts(Boolean(data.hasMore));
    } catch {
      toast({
        tone: "error",
        title: "Could not load earlier posts",
        description: "Please check your connection and try again.",
      });
    } finally {
      setLoadingMorePosts(false);
    }
  }

  async function handleConfirmDeletePost() {
    if (!circle || !deleteTarget || deletingPost) return;
    setDeletingPost(true);
    try {
      const res = await fetch(
        `/api/support-circles/${encodeURIComponent(circle.id)}/posts?id=${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        toast({ tone: "error", title: "Could not delete post" });
      } else {
        setPosts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
        toast({ tone: "info", title: "Post deleted" });
      }
    } finally {
      setDeletingPost(false);
      setDeleteTarget(null);
    }
  }

  async function handleLeaveCircle() {
    if (!circle || leaving) return;
    setLeaving(true);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}/membership`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          tone: "error",
          title: "Cannot leave circle yet",
          description: data.error || "Transfer ownership or archive the circle first.",
        });
        setLeaving(false);
        setLeaveOpen(false);
        return;
      }
      setLeaving(false);
      setLeaveOpen(false);
      toast({ tone: "info", title: `Left ${circle.name}` });
      await reloadAll();
    } catch {
      toast({ tone: "error", title: "Network error while leaving circle" });
      setLeaving(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[920px]" role="status" aria-label="Loading Support Circle">
        <Skeleton className="h-24 w-full" />
        <Card variant="flat" className="mt-6">
          <SkeletonText lines={5} />
        </Card>
      </div>
    );
  }

  if (error || !circle) {
    return (
      <div className="mx-auto w-full max-w-[720px]">
        <EmptyState
          tone="lavender"
          icon={<Lock />}
          title="Support Circle unavailable"
          description={
            error ||
            "This circle may be private, archived, or unavailable to your account right now."
          }
          action={
            <div className="flex flex-wrap gap-2">
              <Link href="/support-circles" className={buttonVariants({ variant: "secondary" })}>
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to Support Circles
              </Link>
              <Link href="/support/urgent" className={buttonVariants({ variant: "urgent" })}>
                Urgent help
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  const topicMeta = getCircleTopicMeta(circle.topic);
  const isActiveMember = circle.viewerStatus === "active";
  const isManager = circle.viewerRole === "owner" || circle.viewerRole === "moderator";
  const isArchived = Boolean(circle.archivedAt);

  return (
    <div className="mx-auto w-full max-w-[960px]">
      <PageHeader
        eyebrow={`Support Circle · ${topicMeta?.label ?? circle.topic} · ${circle.memberCount}/${circle.memberLimit} members`}
        title={circle.name}
        tone={circle.themeTone}
        description={circle.description}
      >
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link href="/support-circles" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            All circles
          </Link>
          <Link href="/support/urgent" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <ShieldAlert className="size-4 text-urgent" aria-hidden="true" />
            Urgent help
          </Link>
          {isActiveMember ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setReportTarget({
                    targetType: "circle",
                    targetId: circle.id,
                    label: "Support Circle",
                  })
                }
              >
                <Flag className="size-4" aria-hidden="true" />
                Report circle
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setLeaveOpen(true)}>
                <LogOut className="size-4" aria-hidden="true" />
                Leave circle
              </Button>
            </>
          ) : null}
        </div>
      </PageHeader>

      <AccountWarningsBanner className="mb-5" />

      {isArchived ? (
        <Alert tone="warning" title="Archived Support Circle (read-only)" className="mb-5">
          <p>
            This circle has been archived. Existing reflections remain readable to active members, and no new posts or joins are accepted.
          </p>
        </Alert>
      ) : null}

      {!isActiveMember ? (
        <Card as="section" variant="flat" className="flex flex-col gap-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-lavender-ink">
              Circle privacy &amp; guidelines
            </p>
            <h2 className="mt-1 font-display text-h3 font-medium text-ink">
              Members-only discussion space
            </h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-soft">
              {circle.guidelines}
            </p>
          </div>

          <Alert tone="info" title="What stays private">
            <p>
              Discussions and member handles inside this circle are hidden until you are an active member. Signed in as{" "}
              <strong>{viewerHandle}</strong>. {getCircleRetentionDisclosure()}
            </p>
          </Alert>

          {circle.viewerStatus === "pending" ? (
            <Alert tone="info" title="Join request awaiting review">
              <p>
                Your request to join <strong>{circle.name}</strong> has been sent to the circle owner and moderators. Check back here or in your circle updates soon.
              </p>
            </Alert>
          ) : circle.viewerStatus === "banned" ? (
            <Alert tone="error" title="Unable to join this circle">
              <p>Your account cannot join this Support Circle.</p>
            </Alert>
          ) : circle.viewerHasPendingInvite ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-lavender/35 bg-lavender-soft/60 p-4">
              <p className="text-sm font-medium text-ink">
                You have a pending invitation to join this Support Circle.
              </p>
              <Link href="/support-circles" className={buttonVariants({ size: "sm" })}>
                Review invitation
              </Link>
            </div>
          ) : isArchived ? (
            <Alert tone="warning" title="Circle is archived">
              <p>Archived circles do not accept new members.</p>
            </Alert>
          ) : circle.isFull ? (
            <Alert tone="warning" title="This Support Circle is full">
              <p>
                This group has reached its {circle.memberLimit}-member capacity ({circle.memberCount}/{circle.memberLimit}) to keep conversation calm and intimate. You can browse other circles anytime.
              </p>
            </Alert>
          ) : circle.joinPolicy === "invite_only" ? (
            <Alert tone="info" title="Invite-only Support Circle">
              <p>Only peers invited by handle from the circle owner or moderator can join.</p>
            </Alert>
          ) : (
            <div className="flex flex-col gap-4 border-t border-line pt-4">
              {joinError ? <Alert tone="error">{joinError}</Alert> : null}
              <label className="flex cursor-pointer items-start gap-3 rounded-card border border-line bg-sunken p-3.5 text-sm font-medium text-ink">
                <input
                  type="checkbox"
                  checked={joinGuidelinesChecked}
                  onChange={(e) => setJoinGuidelinesChecked(e.target.checked)}
                  className="mt-1 size-4 shrink-0 accent-primary"
                />
                <span>
                  I understand this is peer support (not therapy or clinical care), agree to follow Kalma&apos;s{" "}
                  <Link href="/legal/community-guidelines" className="underline underline-offset-2">
                    Community Guidelines
                  </Link>{" "}
                  and this circle&apos;s guidelines, and consent to keeping circle discussions respectful and confidential.
                </span>
              </label>

              <div className="flex justify-end">
                <Button disabled={!joinGuidelinesChecked} loading={joining} onClick={() => void handleJoinCircle()}>
                  {circle.joinPolicy === "approval" ? "Request to join" : "Join circle"}
                </Button>
              </div>
            </div>
          )}
        </Card>
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={(v) =>
            setActiveTab(v as "discussions" | "members" | "guidelines" | "moderation")
          }
        >
          <TabsList>
            <TabsTrigger value="discussions">
              <MessageSquare className="mr-1.5 size-4" aria-hidden="true" />
              Discussions
            </TabsTrigger>
            <TabsTrigger value="members">
              <Users className="mr-1.5 size-4" aria-hidden="true" />
              Members ({circle.memberCount})
              {isManager && pendingRequests.length > 0 ? ` · ${pendingRequests.length} req` : ""}
            </TabsTrigger>
            <TabsTrigger value="guidelines">
              <BookOpen className="mr-1.5 size-4" aria-hidden="true" />
              Guidelines
            </TabsTrigger>
            {isManager ? (
              <TabsTrigger value="moderation">
                <Shield className="mr-1.5 size-4" aria-hidden="true" />
                Moderation
              </TabsTrigger>
            ) : null}
          </TabsList>

          <TabsContent value="discussions" className="mt-5 flex flex-col gap-5">
            {!isArchived ? (
              <Card as="section" variant="flat" aria-labelledby="circle-composer-heading">
                <CardTitle as="h2" id="circle-composer-heading" className="text-lg">
                  Share with {circle.name}
                </CardTitle>
                <CardDescription className="mt-1">
                  Only active members of this circle can read your post.
                </CardDescription>

                <form onSubmit={handleCreatePost} className="mt-4 flex flex-col gap-3">
                  {postError ? <Alert tone="error">{postError}</Alert> : null}

                  {!circle.viewerGuidelinesAccepted ? (
                    <Alert tone="warning" title="Updated circle guidelines">
                      <p>Please review and confirm the updated circle guidelines before posting:</p>
                      <p className="mt-2 whitespace-pre-wrap text-xs">{circle.guidelines}</p>
                      <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-semibold">
                        <input
                          type="checkbox"
                          checked={reacceptChecked}
                          onChange={(e) => setReacceptChecked(e.target.checked)}
                          className="size-4 accent-primary"
                        />
                        I accept the updated circle guidelines
                      </label>
                    </Alert>
                  ) : null}

                  <div className="flex flex-wrap gap-2" role="group" aria-label="Post category">
                    {CIRCLE_POST_TYPES.map((pt) => {
                      const active = newPostType === pt.value;
                      return (
                        <button
                          key={pt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setNewPostType(pt.value)}
                          className={cn(
                            "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium transition-colors",
                            active
                              ? "border-lavender/40 bg-lavender-soft text-lavender-ink"
                              : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                          )}
                        >
                          {pt.label}
                        </button>
                      );
                    })}
                  </div>

                  <Textarea
                    label="Your reflection"
                    rows={3}
                    maxLength={CIRCLE_POST_MAX_LENGTH}
                    value={newPostContent}
                    onChange={(e) => setNewPostContent(e.target.value)}
                    placeholder="What is on your mind today? Take your time…"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-soft">
                      <input
                        type="checkbox"
                        checked={useContentWarning}
                        onChange={(e) => setUseContentWarning(e.target.checked)}
                        className="size-4 accent-primary"
                      />
                      Add a content warning
                    </label>
                    <span className="text-xs tabular-nums text-ink-faint">
                      {newPostContent.length} / {CIRCLE_POST_MAX_LENGTH}
                    </span>
                  </div>

                  {useContentWarning ? (
                    <Input
                      label="Content warning label"
                      maxLength={CIRCLE_CONTENT_WARNING_MAX_LENGTH}
                      value={newWarning}
                      onChange={(e) => setNewWarning(e.target.value)}
                      placeholder="e.g. Heavy grief, burnout"
                    />
                  ) : null}

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      loading={posting}
                      disabled={
                        !newPostContent.trim() || (!circle.viewerGuidelinesAccepted && !reacceptChecked)
                      }
                    >
                      <Send className="size-4" aria-hidden="true" />
                      Post to circle
                    </Button>
                  </div>
                </form>
              </Card>
            ) : null}

            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter circle posts">
              <button
                type="button"
                aria-pressed={selectedPostType === "all"}
                onClick={() => setSelectedPostType("all")}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium transition-colors",
                  selectedPostType === "all"
                    ? "border-lavender/40 bg-lavender-soft text-lavender-ink"
                    : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                All posts
              </button>
              {CIRCLE_POST_TYPES.map((pt) => (
                <button
                  key={pt.value}
                  type="button"
                  aria-pressed={selectedPostType === pt.value}
                  onClick={() => setSelectedPostType(pt.value)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium transition-colors",
                    selectedPostType === pt.value
                      ? "border-lavender/40 bg-lavender-soft text-lavender-ink"
                      : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                  )}
                >
                  {pt.label}
                </button>
              ))}
            </div>

            {postsError ? (
              <Alert tone="error" title="Could not load circle discussions">
                <p>{postsError}</p>
                <div className="mt-3">
                  <Button size="sm" variant="secondary" onClick={() => void reloadAll()}>
                    Try again
                  </Button>
                </div>
              </Alert>
            ) : posts.length === 0 ? (
              <EmptyState
                tone="lavender"
                icon={<MessageSquare />}
                title="No reflections shared here yet"
                description="Start gently when you feel ready. Even a brief check-in or word of encouragement helps set a warm tone."
              />
            ) : (
              <div className="flex flex-col gap-4">
                {posts.map((post) => (
                  <SupportCirclePostCard
                    key={post.id}
                    circleId={circle.id}
                    post={post}
                    archived={isArchived}
                    onPostUpdated={(updated) =>
                      setPosts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
                    }
                    onRequestDeletePost={(target) => setDeleteTarget(target)}
                    onRequestReport={(target) => setReportTarget(target)}
                  />
                ))}
                {hasMorePosts ? (
                  <div className="flex justify-center pt-2">
                    <Button variant="secondary" loading={loadingMorePosts} onClick={() => void handleLoadMorePosts()}>
                      Load earlier posts
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </TabsContent>

          <TabsContent value="members" className="mt-5">
            {membersError ? (
              <Alert tone="error" title="Could not load circle members" className="mb-4">
                <p>{membersError}</p>
                <div className="mt-3">
                  <Button size="sm" variant="secondary" onClick={() => void reloadAll()}>
                    Try again
                  </Button>
                </div>
              </Alert>
            ) : null}
            <SupportCircleMembersPanel
              circle={circle}
              members={members}
              pendingRequests={pendingRequests}
              pendingInvitations={pendingInvitations}
              onReload={reloadAll}
              onRequestReport={(target) => setReportTarget(target)}
            />
          </TabsContent>

          <TabsContent value="guidelines" className="mt-5 flex flex-col gap-4">
            <Card variant="flat">
              <CardTitle as="h2">Circle guidelines</CardTitle>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                {circle.guidelines}
              </p>
            </Card>
            <Card variant="sunken">
              <CardTitle as="h2" className="text-base">
                Privacy, retention &amp; safety boundaries
              </CardTitle>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                {getCircleRetentionDisclosure()} Support Circles are peer-led communities and are not medical, diagnostic, or clinical care. If you or someone else needs immediate support, visit{" "}
                <Link href="/support/urgent" className="font-medium text-urgent-ink underline underline-offset-2">
                  Urgent Help
                </Link>
                .
              </p>
            </Card>
          </TabsContent>

          {isManager ? (
            <TabsContent value="moderation" className="mt-5">
              <SupportCircleModerationPanel
                circle={circle}
                members={members}
                onCircleChanged={reloadAll}
              />
            </TabsContent>
          ) : null}
        </Tabs>
      )}

      <CircleReportDialog
        circleId={circle.id}
        target={reportTarget}
        onClose={() => setReportTarget(null)}
      />

      <ConfirmActionDialog
        open={Boolean(deleteTarget)}
        title="Delete this circle post?"
        description="Your post will be removed from this circle and hidden from all members."
        confirmLabel="Delete post"
        confirmTone="urgent"
        loading={deletingPost}
        onConfirm={() => void handleConfirmDeletePost()}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmActionDialog
        open={leaveOpen}
        title={`Leave ${circle.name}?`}
        description={
          circle.viewerRole === "owner"
            ? "As the circle owner, please transfer ownership to another active member or archive the circle under Moderation before leaving."
            : "You will no longer see circle discussions or member handles unless you rejoin later."
        }
        confirmLabel="Leave circle"
        confirmTone="urgent"
        loading={leaving}
        onConfirm={() => void handleLeaveCircle()}
        onClose={() => setLeaveOpen(false)}
      />
    </div>
  );
}
