"use client";

import { Ban, LifeBuoy, PenSquare, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  COMMUNITY_POST_TYPES,
  COMMUNITY_TOPICS,
  CONTENT_WARNING_MAX_LENGTH,
  POST_MAX_LENGTH,
  type CommunityPostType,
  type CommunityTopicSlug,
} from "@/lib/community/constants";
import type { CommunityPostDTO } from "@/lib/community/server";
import { cn } from "@/lib/cn";
import { getResponseErrorMessage } from "@/lib/http-error";
import { AccountWarningsBanner } from "./account-warnings-banner";
import { BlocksDialog, ConfirmActionDialog, ReportDialog, type ReportTarget } from "./community-dialogs";
import { CommunityPostCard } from "./community-post-card";

const PAGE_SIZE = 15;

export function CommunityWorkspace({
  viewerHandle,
  initialGuidelinesConfirmed,
}: {
  viewerHandle: string;
  initialGuidelinesConfirmed: boolean;
}) {
  const { toast } = useToast();

  // Feed state
  const [posts, setPosts] = useState<CommunityPostDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<CommunityTopicSlug | "all">("all");
  const [selectedType, setSelectedType] = useState<CommunityPostType | "all">("all");

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [newTopic, setNewTopic] = useState<CommunityTopicSlug>("general-support");
  const [newType, setNewType] = useState<CommunityPostType>("discussion");
  const [newContent, setNewContent] = useState("");
  const [useContentWarning, setUseContentWarning] = useState(false);
  const [newWarning, setNewWarning] = useState("");
  const [guidelinesConfirmed, setGuidelinesConfirmed] = useState(initialGuidelinesConfirmed);
  const [guidelinesChecked, setGuidelinesChecked] = useState(initialGuidelinesConfirmed);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  // Safety dialogs
  const [blocksOpen, setBlocksOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CommunityPostDTO | null>(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [blockTarget, setBlockTarget] = useState<{ handle: string; postId?: string; commentId?: string } | null>(null);
  const [blockingUser, setBlockingUser] = useState(false);

  const fetchFeedPage = useCallback(
    async (topic: CommunityTopicSlug | "all", postType: CommunityPostType | "all", offset = 0) => {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(offset),
      });
      if (topic !== "all") params.set("topic", topic);
      if (postType !== "all") params.set("postType", postType);

      const res = await fetch(`/api/community/posts?${params.toString()}`);
      const data = (await res.json().catch(() => ({}))) as {
        posts?: CommunityPostDTO[];
        hasMore?: boolean;
        guidelinesConfirmed?: boolean;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(getResponseErrorMessage(res, data, "Unable to load community posts right now."));
      }

      return data;
    },
    [],
  );

  const loadFeed = useCallback(
    async (offset = 0, append = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const data = await fetchFeedPage(selectedTopic, selectedType, offset);
        const incoming = data.posts ?? [];
        setPosts((prev) => (append ? [...prev, ...incoming] : incoming));
        setHasMore(Boolean(data.hasMore));
        if (typeof data.guidelinesConfirmed === "boolean") {
          setGuidelinesConfirmed(data.guidelinesConfirmed);
          if (data.guidelinesConfirmed) setGuidelinesChecked(true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unable to load community posts right now.";
        if (append) {
          toast({ tone: "error", title: "Could not load older posts", description: msg });
        } else {
          setError(msg);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [fetchFeedPage, selectedTopic, selectedType, toast],
  );

  useEffect(() => {
    let active = true;
    fetchFeedPage(selectedTopic, selectedType, 0)
      .then((data) => {
        if (!active) return;
        setPosts(data.posts ?? []);
        setHasMore(Boolean(data.hasMore));
        if (typeof data.guidelinesConfirmed === "boolean") {
          setGuidelinesConfirmed(data.guidelinesConfirmed);
          if (data.guidelinesConfirmed) setGuidelinesChecked(true);
        }
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load community posts right now.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchFeedPage, selectedTopic, selectedType]);

  function handleSelectTopic(topic: CommunityTopicSlug | "all") {
    if (topic === selectedTopic) return;
    setLoading(true);
    setError(null);
    setSelectedTopic(topic);
  }

  function handleSelectType(type: CommunityPostType | "all") {
    if (type === selectedType) return;
    setLoading(true);
    setError(null);
    setSelectedType(type);
  }

  async function handlePublish(event: FormEvent) {
    event.preventDefault();
    if (publishing) return;
    setComposerError(null);

    if (!guidelinesConfirmed && !guidelinesChecked) {
      setComposerError("Please confirm the Community Guidelines reminder before sharing your first post.");
      return;
    }

    setPublishing(true);
    try {
      const res = await fetch("/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: newTopic,
          postType: newType,
          content: newContent,
          contentWarning: useContentWarning && newWarning.trim() ? newWarning.trim() : null,
          guidelinesConfirmed: guidelinesConfirmed ? true : guidelinesChecked,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        post?: CommunityPostDTO;
        guidelinesConfirmed?: boolean;
        error?: string;
      };

      if (!res.ok || !data.post) {
        setComposerError(data.error || "Unable to publish post right now.");
        setPublishing(false);
        return;
      }

      if (data.guidelinesConfirmed) {
        setGuidelinesConfirmed(true);
        setGuidelinesChecked(true);
      }

      const matchesTopic = selectedTopic === "all" || data.post.topic === selectedTopic;
      const matchesType = selectedType === "all" || data.post.postType === selectedType;
      if (matchesTopic && matchesType) {
        setPosts((prev) => [data.post!, ...prev]);
      }

      setNewContent("");
      setNewWarning("");
      setUseContentWarning(false);
      setComposerOpen(false);
      setPublishing(false);
      toast({ tone: "success", title: "Shared with Community" });
    } catch {
      setComposerError("Network error while sharing your post. Please try again.");
      setPublishing(false);
    }
  }

  async function handleConfirmDeletePost() {
    if (!deleteTarget || deletingPost) return;
    setDeletingPost(true);

    try {
      const res = await fetch(`/api/community/posts?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not delete post", description: data.error });
        setDeletingPost(false);
        return;
      }

      setPosts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      setDeleteTarget(null);
      setDeletingPost(false);
      toast({ tone: "info", title: "Post deleted" });
    } catch {
      toast({ tone: "error", title: "Could not delete post", description: "Please try again." });
      setDeletingPost(false);
    }
  }

  async function handleConfirmBlockUser() {
    if (!blockTarget || blockingUser) return;
    setBlockingUser(true);

    try {
      const payload = blockTarget.postId
        ? { postId: blockTarget.postId }
        : blockTarget.commentId
          ? { commentId: blockTarget.commentId }
          : { handle: blockTarget.handle };

      const res = await fetch("/api/community/blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not block member", description: data.error });
        setBlockingUser(false);
        return;
      }

      const blockedHandle = blockTarget.handle;
      setBlockTarget(null);
      setBlockingUser(false);
      setPosts((prev) => prev.filter((p) => p.authorHandle !== blockedHandle));
      toast({
        tone: "info",
        title: `Blocked ${blockedHandle}`,
        description: "You will no longer see their posts or replies here.",
      });
      void loadFeed(0, false);
    } catch {
      toast({ tone: "error", title: "Could not block member", description: "Please try again." });
      setBlockingUser(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[960px]">
      <PageHeader
        eyebrow="Community"
        title="Community"
        tone="sky"
        description="A calm, moderated peer-support space. You appear only as your pseudonym, never your email or private journal."
      >
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link
            href="/support-circles"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-lavender/35 bg-lavender-soft px-3.5 text-sm font-medium text-lavender-ink transition-colors hover:bg-lavender-soft/80"
          >
            <Users className="size-4" aria-hidden="true" />
            Support Circles
          </Link>
          <Button variant="secondary" size="sm" onClick={() => setBlocksOpen(true)}>
            <Ban className="size-4" aria-hidden="true" />
            Blocked accounts
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setComposerOpen((open) => !open);
              setComposerError(null);
            }}
          >
            <PenSquare className="size-4" aria-hidden="true" />
            {composerOpen ? "Close composer" : "Share a post"}
          </Button>
        </div>
      </PageHeader>

      <AccountWarningsBanner className="mb-5" />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        {/* Main feed column */}
        <div className="min-w-0 flex flex-col gap-5">
          {/* Post Composer */}
          {composerOpen ? (
            <Card as="section" aria-labelledby="composer-heading">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <CardTitle as="h2" id="composer-heading">
                    Share with the community
                  </CardTitle>
                  <CardDescription className="mt-0.5">
                    Posting as <span className="font-semibold text-ink">{viewerHandle}</span> · Plain text only
                  </CardDescription>
                </div>
              </div>

              <form onSubmit={handlePublish} className="flex flex-col gap-4">
                {composerError ? <Alert tone="error">{composerError}</Alert> : null}

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
                    Category
                    <select
                      value={newType}
                      onChange={(e) => setNewType(e.target.value as CommunityPostType)}
                      className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
                    >
                      {COMMUNITY_POST_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
                    Topic
                    <select
                      value={newTopic}
                      onChange={(e) => setNewTopic(e.target.value as CommunityTopicSlug)}
                      className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
                    >
                      {COMMUNITY_TOPICS.map((t) => (
                        <option key={t.slug} value={t.slug}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div>
                  <Textarea
                    label="What's on your mind?"
                    rows={5}
                    maxLength={POST_MAX_LENGTH}
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    placeholder="Share what you are going through, a small step that helped, or encouragement for others…"
                    required
                  />
                  <div className="mt-1.5 flex justify-end text-xs tabular-nums text-ink-faint">
                    {newContent.length.toLocaleString()} / {POST_MAX_LENGTH.toLocaleString()}
                  </div>
                </div>

                <div className="rounded-card border border-line bg-sunken p-3.5">
                  <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={useContentWarning}
                      onChange={(e) => setUseContentWarning(e.target.checked)}
                      className="size-4 accent-primary"
                    />
                    <span>Add a content warning so readers can choose before opening</span>
                  </label>

                  {useContentWarning ? (
                    <div className="mt-3">
                      <Input
                        label="Content warning label"
                        hint="Describe the sensitive theme briefly (for example: mentions of panic attacks or grief)."
                        maxLength={CONTENT_WARNING_MAX_LENGTH}
                        value={newWarning}
                        onChange={(e) => setNewWarning(e.target.value)}
                        placeholder="Mentions of…"
                      />
                    </div>
                  ) : null}
                </div>

                {!guidelinesConfirmed ? (
                  <div className="rounded-card border border-sky/30 bg-sky-soft p-4 text-sm text-sky-ink">
                    <p className="font-semibold">Before your first post</p>
                    <p className="mt-1 leading-relaxed">
                      Please keep Kalma gentle and respectful: speak from your own experience, avoid giving medical advice or diagnosing anyone, never share private details, and use content warnings for heavy topics.
                    </p>
                    <label className="mt-3 flex cursor-pointer items-start gap-3 font-medium">
                      <input
                        type="checkbox"
                        checked={guidelinesChecked}
                        onChange={(e) => setGuidelinesChecked(e.target.checked)}
                        className="mt-1 size-4 shrink-0 accent-primary"
                      />
                      <span>
                        I have read and agree to follow the{" "}
                        <Link href="/legal/community-guidelines" className="underline underline-offset-2">
                          Community Guidelines
                        </Link>
                        .
                      </span>
                    </label>
                  </div>
                ) : (
                  <p className="text-xs text-ink-faint">
                    Reminder: share kindly and respect privacy.{" "}
                    <Link href="/legal/community-guidelines" className="underline underline-offset-2 hover:text-ink">
                      Read Community Guidelines
                    </Link>
                  </p>
                )}

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setComposerOpen(false);
                      setComposerError(null);
                    }}
                    disabled={publishing}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" loading={publishing} disabled={!newContent.trim()}>
                    Publish post
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}

          {/* Topic & category filters */}
          <section aria-label="Filter discussions" className="flex flex-col gap-3">
            <div className="flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                aria-pressed={selectedTopic === "all"}
                onClick={() => handleSelectTopic("all")}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center rounded-control border px-3.5 text-sm font-medium transition-colors",
                  selectedTopic === "all"
                    ? "border-sky/40 bg-sky-soft text-sky-ink"
                    : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                All topics
              </button>
              {COMMUNITY_TOPICS.map((topic) => {
                const active = selectedTopic === topic.slug;
                return (
                  <button
                    key={topic.slug}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectTopic(topic.slug)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 items-center rounded-control border px-3.5 text-sm font-medium transition-colors",
                      active
                        ? "border-sky/40 bg-sky-soft text-sky-ink"
                        : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                    )}
                  >
                    {topic.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-ink-faint">Show:</span>
              <button
                type="button"
                aria-pressed={selectedType === "all"}
                onClick={() => handleSelectType("all")}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-control px-3 text-xs font-medium transition-colors",
                  selectedType === "all" ? "bg-sunken text-ink" : "text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                Everything
              </button>
              {COMMUNITY_POST_TYPES.map((type) => {
                const active = selectedType === type.value;
                return (
                  <button
                    key={type.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectType(type.value)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-control px-3 text-xs font-medium transition-colors",
                      active ? "bg-sunken text-ink" : "text-ink-soft hover:bg-sunken hover:text-ink",
                    )}
                  >
                    {type.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Feed List */}
          {loading ? (
            <div role="status" aria-label="Loading community feed" className="flex flex-col gap-4">
              {[0, 1, 2].map((i) => (
                <Card key={i} variant="flat">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-9 rounded-full" />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <Skeleton className="h-4 w-36" />
                      <Skeleton className="h-3 w-52" />
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col gap-2">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-5/6" />
                  </div>
                </Card>
              ))}
            </div>
          ) : error ? (
            <Alert tone="error" title="Could not load community posts">
              <p>{error}</p>
              <div className="mt-3">
                <Button size="sm" variant="secondary" onClick={() => loadFeed(0, false)}>
                  Try again
                </Button>
              </div>
            </Alert>
          ) : posts.length === 0 ? (
            <EmptyState
              tone="sky"
              icon={<Users />}
              title={selectedTopic === "all" && selectedType === "all" ? "A quiet space, ready when you are" : "No posts match this filter yet"}
              description={
                selectedTopic === "all" && selectedType === "all"
                  ? "Sometimes it helps just to know someone else understands. Start a conversation whenever you're ready."
                  : "Try viewing all topics, or share the first post here."
              }
              action={
                <>
                  {(selectedTopic !== "all" || selectedType !== "all") ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSelectedTopic("all");
                        setSelectedType("all");
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : null}
                  <Button onClick={() => setComposerOpen(true)}>
                    <PenSquare className="size-4" aria-hidden="true" />
                    Share a post
                  </Button>
                </>
              }
            />
          ) : (
            <div className="flex flex-col gap-4">
              {posts.map((post) => (
                <CommunityPostCard
                  key={post.id}
                  post={post}
                  onPostUpdated={(updated) =>
                    setPosts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
                  }
                  onRequestDeletePost={(target) => setDeleteTarget(target)}
                  onRequestBlockUser={(target) => setBlockTarget(target)}
                  onRequestReport={(target) => setReportTarget(target)}
                />
              ))}

              {hasMore ? (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="secondary"
                    loading={loadingMore}
                    onClick={() => loadFeed(posts.length, true)}
                  >
                    Show older posts
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Sticky Desktop Context Rail */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-8" aria-label="Community safety and guidelines">
          <Card variant="tinted" tone="sky" padding="md">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-sky-ink" aria-hidden="true" />
              <div>
                <h2 className="font-semibold text-sky-ink">Kindness &amp; safety</h2>
                <p className="mt-1 text-sm leading-relaxed text-sky-ink/90">
                  Everyone here is a peer, not a clinician. Speak gently, protect privacy, and report posts that worry you.
                </p>
                <div className="mt-3 flex flex-col gap-1.5 text-sm font-medium">
                  <Link href="/legal/community-guidelines" className="text-sky-ink underline underline-offset-2">
                    Community Guidelines
                  </Link>
                  <button
                    type="button"
                    onClick={() => setBlocksOpen(true)}
                    className="text-left text-sky-ink underline underline-offset-2"
                  >
                    Manage blocked accounts
                  </button>
                </div>
              </div>
            </div>
          </Card>

          <Card variant="tinted" tone="lavender" padding="md">
            <div className="flex items-start gap-3">
              <Users className="mt-0.5 size-5 shrink-0 text-lavender-ink" aria-hidden="true" />
              <div>
                <h2 className="font-semibold text-lavender-ink">Prefer smaller groups?</h2>
                <p className="mt-1 text-sm leading-relaxed text-lavender-ink/90">
                  Join a small, topic-based Support Circle (up to 12 peers) for quieter ongoing encouragement.
                </p>
                <Link
                  href="/support-circles"
                  className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-control border border-lavender/35 bg-surface px-3.5 text-sm font-medium text-lavender-ink transition-colors hover:bg-sunken"
                >
                  Browse Support Circles
                </Link>
              </div>
            </div>
          </Card>

          <Card variant="flat" padding="md">
            <div className="flex items-start gap-3">
              <LifeBuoy className="mt-0.5 size-5 shrink-0 text-urgent" aria-hidden="true" />
              <div>
                <h2 className="font-semibold text-ink">Need urgent support?</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  Community moderation is not monitored 24/7. For immediate safety concerns, reach verified crisis support right away.
                </p>
                <Link
                  href="/support/urgent"
                  className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-control border border-urgent/35 bg-urgent-soft px-3.5 text-sm font-medium text-urgent-ink"
                >
                  <ShieldAlert className="size-4" aria-hidden="true" />
                  Urgent help resources
                </Link>
              </div>
            </div>
          </Card>
        </aside>
      </div>

      {/* Modals */}
      <ReportDialog target={reportTarget} onClose={() => setReportTarget(null)} />

      <BlocksDialog
        open={blocksOpen}
        onClose={() => setBlocksOpen(false)}
        onBlocksChanged={() => {
          void loadFeed(0, false);
        }}
      />

      <ConfirmActionDialog
        open={Boolean(deleteTarget)}
        title="Delete this post?"
        description="Your post will be removed from the community right away and cannot be restored."
        confirmLabel="Delete post"
        confirmTone="urgent"
        loading={deletingPost}
        onConfirm={handleConfirmDeletePost}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmActionDialog
        open={Boolean(blockTarget)}
        title={blockTarget ? `Block ${blockTarget.handle}?` : "Block member?"}
        description="You won't see each other's posts, replies, or reactions in Community. Blocking is private and does not notify them."
        confirmLabel="Block member"
        confirmTone="urgent"
        loading={blockingUser}
        onConfirm={handleConfirmBlockUser}
        onClose={() => setBlockTarget(null)}
      />
    </div>
  );
}
