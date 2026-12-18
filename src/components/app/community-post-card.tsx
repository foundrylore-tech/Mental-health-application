"use client";

import {
  Ban,
  ChevronDown,
  ChevronUp,
  Flag,
  HeartHandshake,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Sparkles,
  ThumbsUp,
  Trash2,
  UserCheck,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContentWarning } from "@/components/ui/content-warning";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { SkeletonText } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  COMMENT_MAX_LENGTH,
  COMMUNITY_POST_TYPES,
  COMMUNITY_REACTIONS,
  COMMUNITY_TOPICS,
  CONTENT_WARNING_MAX_LENGTH,
  getPostTypeMeta,
  getTopicMeta,
  POST_MAX_LENGTH,
  type CommunityPostType,
  type CommunityReactionType,
  type CommunityTopicSlug,
} from "@/lib/community/constants";
import type { CommunityCommentDTO, CommunityPostDTO, ReactionCounts } from "@/lib/community/server";
import { cn } from "@/lib/cn";
import type { ReportTarget } from "./community-dialogs";

const reactionIcons: Record<CommunityReactionType, typeof HeartHandshake> = {
  "sending-support": HeartHandshake,
  "i-understand": UserCheck,
  "thank-you": ThumbsUp,
  "celebrating-you": Sparkles,
};

function avatarToneForHandle(handle: string): "sky" | "lavender" | "moss" | "apricot" | "primary" {
  const tones = ["sky", "lavender", "moss", "apricot", "primary"] as const;
  let hash = 0;
  for (let i = 0; i < handle.length; i += 1) {
    hash = (hash * 31 + handle.charCodeAt(i)) >>> 0;
  }
  return tones[hash % tones.length];
}

function formatFriendlyDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function CommunityPostCard({
  post,
  onPostUpdated,
  onRequestDeletePost,
  onRequestBlockUser,
  onRequestReport,
}: {
  post: CommunityPostDTO;
  onPostUpdated: (updated: CommunityPostDTO) => void;
  onRequestDeletePost: (post: CommunityPostDTO) => void;
  onRequestBlockUser: (target: { handle: string; postId?: string; commentId?: string }) => void;
  onRequestReport: (target: ReportTarget) => void;
}) {
  const { toast } = useToast();

  // Reaction state
  const [reactingType, setReactingType] = useState<CommunityReactionType | null>(null);

  // Edit post state
  const [editing, setEditing] = useState(false);
  const [editTopic, setEditTopic] = useState<CommunityTopicSlug>(post.topic);
  const [editType, setEditType] = useState<CommunityPostType>(post.postType);
  const [editContent, setEditContent] = useState(post.content);
  const [editWarning, setEditWarning] = useState(post.contentWarning ?? "");
  const [savingEdit, setSavingEdit] = useState(false);

  // Comments state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommunityCommentDTO[]>([]);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [commentCount, setCommentCount] = useState(post.commentCount);
  const [replyText, setReplyText] = useState("");
  const [replySubmitting, setReplySubmitting] = useState(false);

  // Comment edit/delete
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState("");
  const [savingCommentId, setSavingCommentId] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);

  const topicMeta = getTopicMeta(post.topic);
  const typeMeta = getPostTypeMeta(post.postType);

  async function handleToggleReaction(type: CommunityReactionType) {
    if (reactingType) return;
    const clearing = post.viewerReaction === type;
    setReactingType(type);

    try {
      const res = await fetch(
        clearing ? `/api/community/reactions?postId=${encodeURIComponent(post.id)}` : "/api/community/reactions",
        clearing
          ? { method: "DELETE" }
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ postId: post.id, reactionType: type }),
            },
      );
      const data = (await res.json().catch(() => ({}))) as {
        reactionCounts?: ReactionCounts;
        viewerReaction?: CommunityReactionType | null;
        error?: string;
      };
      if (!res.ok || !data.reactionCounts) {
        toast({ tone: "error", title: "Could not save reaction", description: data.error });
        setReactingType(null);
        return;
      }

      onPostUpdated({
        ...post,
        reactionCounts: data.reactionCounts,
        viewerReaction: data.viewerReaction ?? null,
      });
    } catch {
      toast({ tone: "error", title: "Could not save reaction", description: "Please check your connection." });
    } finally {
      setReactingType(null);
    }
  }

  async function handleSavePostEdit(event: FormEvent) {
    event.preventDefault();
    if (savingEdit) return;
    setSavingEdit(true);

    try {
      const res = await fetch("/api/community/posts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: post.id,
          topic: editTopic,
          postType: editType,
          content: editContent,
          contentWarning: editWarning.trim() ? editWarning.trim() : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { post?: CommunityPostDTO; error?: string };
      if (!res.ok || !data.post) {
        toast({ tone: "error", title: "Could not update post", description: data.error });
        setSavingEdit(false);
        return;
      }

      onPostUpdated(data.post);
      setEditing(false);
      setSavingEdit(false);
      toast({ tone: "success", title: "Post updated" });
    } catch {
      toast({ tone: "error", title: "Could not update post", description: "Please try again." });
      setSavingEdit(false);
    }
  }

  async function loadComments(offset = 0, append = false) {
    setCommentsLoading(true);
    setCommentsError(null);
    try {
      const res = await fetch(
        `/api/community/comments?postId=${encodeURIComponent(post.id)}&limit=20&offset=${offset}`,
      );
      const data = (await res.json().catch(() => ({}))) as {
        comments?: CommunityCommentDTO[];
        hasMore?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Unable to load replies.");
      }

      const incoming = data.comments ?? [];
      setComments((prev) => (append ? [...prev, ...incoming] : incoming));
      setCommentsHasMore(Boolean(data.hasMore));
      setCommentsLoaded(true);
    } catch (err) {
      setCommentsError(err instanceof Error ? err.message : "Unable to load replies.");
    } finally {
      setCommentsLoading(false);
    }
  }

  function handleToggleComments() {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next && !commentsLoaded) {
      void loadComments(0, false);
    }
  }

  async function handleSubmitReply(event: FormEvent) {
    event.preventDefault();
    if (replySubmitting || !replyText.trim()) return;
    setReplySubmitting(true);

    try {
      const res = await fetch("/api/community/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id, content: replyText }),
      });
      const data = (await res.json().catch(() => ({}))) as { comment?: CommunityCommentDTO; error?: string };
      if (!res.ok || !data.comment) {
        toast({ tone: "error", title: "Could not post reply", description: data.error });
        setReplySubmitting(false);
        return;
      }

      setComments((prev) => [...prev, data.comment!]);
      setCommentCount((c) => c + 1);
      setReplyText("");
      setCommentsLoaded(true);
      setReplySubmitting(false);
      toast({ tone: "success", title: "Reply posted" });
    } catch {
      toast({ tone: "error", title: "Could not post reply", description: "Please try again." });
      setReplySubmitting(false);
    }
  }

  async function handleSaveCommentEdit(commentId: string) {
    if (savingCommentId || !editingCommentText.trim()) return;
    setSavingCommentId(commentId);

    try {
      const res = await fetch("/api/community/comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: commentId, content: editingCommentText }),
      });
      const data = (await res.json().catch(() => ({}))) as { comment?: CommunityCommentDTO; error?: string };
      if (!res.ok || !data.comment) {
        toast({ tone: "error", title: "Could not update reply", description: data.error });
        setSavingCommentId(null);
        return;
      }

      setComments((prev) => prev.map((c) => (c.id === commentId ? data.comment! : c)));
      setEditingCommentId(null);
      setEditingCommentText("");
      setSavingCommentId(null);
      toast({ tone: "success", title: "Reply updated" });
    } catch {
      toast({ tone: "error", title: "Could not update reply", description: "Please try again." });
      setSavingCommentId(null);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (deletingCommentId) return;
    setDeletingCommentId(commentId);
    try {
      const res = await fetch(`/api/community/comments?id=${encodeURIComponent(commentId)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not delete reply", description: data.error });
        setDeletingCommentId(null);
        return;
      }

      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentCount((c) => Math.max(0, c - 1));
      setDeletingCommentId(null);
      toast({ tone: "info", title: "Reply deleted" });
    } catch {
      toast({ tone: "error", title: "Could not delete reply", description: "Please try again." });
      setDeletingCommentId(null);
    }
  }

  const bodyNode = (
    <p className="whitespace-pre-wrap break-words text-[0.975rem] leading-relaxed text-ink">{post.content}</p>
  );

  return (
    <Card as="article" variant="flat" className="transition-colors">
      {/* Header row with unboxed metadata */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Avatar name={post.authorHandle} tone={avatarToneForHandle(post.authorHandle)} size="sm" decorative />
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="truncate font-semibold text-ink">{post.authorHandle}</span>
              {post.isOwn ? <span className="text-xs font-medium text-sky-ink">You</span> : null}
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-faint">
              <span className="font-medium text-ink-soft">{typeMeta?.label ?? post.postType}</span>
              <span aria-hidden="true">·</span>
              <span>{topicMeta?.label ?? post.topic}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={post.createdAt} className="tabular-nums">
                {formatFriendlyDate(post.createdAt)}
              </time>
              {post.edited ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Edited</span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`More options for post by ${post.authorHandle}`}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
            >
              <MoreHorizontal className="size-5" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {post.isOwn ? (
              <>
                <DropdownMenuItem
                  onSelect={() => {
                    setEditTopic(post.topic);
                    setEditType(post.postType);
                    setEditContent(post.content);
                    setEditWarning(post.contentWarning ?? "");
                    setEditing(true);
                  }}
                >
                  <Pencil aria-hidden="true" />
                  Edit post
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onRequestDeletePost(post)}>
                  <Trash2 aria-hidden="true" />
                  Delete post
                </DropdownMenuItem>
              </>
            ) : (
              <>
                <DropdownMenuItem
                  onSelect={() => onRequestReport({ type: "post", id: post.id, authorHandle: post.authorHandle })}
                >
                  <Flag aria-hidden="true" />
                  Report post
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => onRequestReport({ type: "user", handle: post.authorHandle })}
                >
                  <Flag aria-hidden="true" />
                  Report {post.authorHandle}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => onRequestBlockUser({ handle: post.authorHandle, postId: post.id })}
                >
                  <Ban aria-hidden="true" />
                  Block {post.authorHandle}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Post body or inline editor */}
      <div className="mt-4">
        {editing ? (
          <form onSubmit={handleSavePostEdit} className="flex flex-col gap-3 rounded-card border border-line bg-sunken p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                Category
                <select
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as CommunityPostType)}
                  className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm text-ink"
                >
                  {COMMUNITY_POST_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                Topic
                <select
                  value={editTopic}
                  onChange={(e) => setEditTopic(e.target.value as CommunityTopicSlug)}
                  className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm text-ink"
                >
                  {COMMUNITY_TOPICS.map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <Textarea
              label="Edit your post"
              rows={4}
              maxLength={POST_MAX_LENGTH}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              required
            />

            <Input
              label="Content warning (optional)"
              hint="Leave empty to remove the content warning."
              maxLength={CONTENT_WARNING_MAX_LENGTH}
              value={editWarning}
              onChange={(e) => setEditWarning(e.target.value)}
              placeholder="e.g. Mentions grief or heavy burnout"
            />

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={savingEdit}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={savingEdit} disabled={!editContent.trim()}>
                Save changes
              </Button>
            </div>
          </form>
        ) : post.contentWarning ? (
          <ContentWarning label={post.contentWarning}>{bodyNode}</ContentWarning>
        ) : (
          bodyNode
        )}
      </div>

      {/* Reactions and Replies Bar */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Supportive responses">
          {COMMUNITY_REACTIONS.map((reaction) => {
            const Icon = reactionIcons[reaction.value];
            const active = post.viewerReaction === reaction.value;
            const count = post.reactionCounts[reaction.value] ?? 0;
            return (
              <button
                key={reaction.value}
                type="button"
                aria-pressed={active}
                disabled={reactingType !== null}
                onClick={() => handleToggleReaction(reaction.value)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-control px-3 text-xs font-medium transition-colors",
                  active
                    ? "bg-sky-soft text-sky-ink"
                    : "text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{reaction.label}</span>
                {count > 0 ? <span className="tabular-nums opacity-85">({count})</span> : null}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-expanded={commentsOpen}
          onClick={handleToggleComments}
          className={cn(
            "inline-flex min-h-11 items-center gap-1.5 rounded-control px-3 text-xs font-medium transition-colors",
            commentsOpen ? "bg-sunken text-ink" : "text-ink-soft hover:bg-sunken hover:text-ink",
          )}
        >
          <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">
            {commentCount === 1 ? "1 reply" : `${commentCount} replies`}
          </span>
          {commentsOpen ? (
            <ChevronUp className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Expandable Comments Section */}
      {commentsOpen ? (
        <div className="mt-4 border-t border-line pt-4">
          {commentsLoading && !commentsLoaded ? (
            <div role="status" aria-label="Loading replies" className="py-2">
              <SkeletonText lines={2} />
            </div>
          ) : commentsError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-error-soft px-3 py-2.5 text-sm text-error-ink">
              <span>{commentsError}</span>
              <Button size="sm" variant="secondary" onClick={() => loadComments(0, false)}>
                Retry
              </Button>
            </div>
          ) : (
            <>
              {comments.length === 0 ? (
                <p className="text-sm text-ink-faint">No replies yet. Be the first to offer kind words.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {comments.map((comment) => (
                    <li key={comment.id} className="py-3 first:pt-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                            <span className="font-semibold text-ink">{comment.authorHandle}</span>
                            {comment.isOwn ? <span className="font-medium text-sky-ink">You</span> : null}
                            <span aria-hidden="true" className="text-ink-faint">·</span>
                            <time dateTime={comment.createdAt} className="tabular-nums text-ink-faint">
                              {formatFriendlyDate(comment.createdAt)}
                            </time>
                            {comment.edited ? (
                              <>
                                <span aria-hidden="true" className="text-ink-faint">·</span>
                                <span className="text-ink-faint">Edited</span>
                              </>
                            ) : null}
                          </div>

                          {editingCommentId === comment.id ? (
                            <div className="mt-2 flex flex-col gap-2">
                              <textarea
                                aria-label="Edit reply"
                                rows={2}
                                maxLength={COMMENT_MAX_LENGTH}
                                value={editingCommentText}
                                onChange={(e) => setEditingCommentText(e.target.value)}
                                className="w-full rounded-control border border-line-strong/70 bg-surface p-2.5 text-sm text-ink"
                              />
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  loading={savingCommentId === comment.id}
                                  onClick={() => handleSaveCommentEdit(comment.id)}
                                  disabled={!editingCommentText.trim()}
                                >
                                  Save
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setEditingCommentId(null);
                                    setEditingCommentText("");
                                  }}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">
                              {comment.content}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {comment.isOwn ? (
                            <>
                              <button
                                type="button"
                                aria-label="Edit reply"
                                onClick={() => {
                                  setEditingCommentId(comment.id);
                                  setEditingCommentText(comment.content);
                                }}
                                className="inline-flex size-11 items-center justify-center rounded-control text-ink-faint hover:bg-sunken hover:text-ink"
                              >
                                <Pencil className="size-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label="Delete reply"
                                disabled={deletingCommentId === comment.id}
                                onClick={() => handleDeleteComment(comment.id)}
                                className="inline-flex size-11 items-center justify-center rounded-control text-ink-faint hover:bg-sunken hover:text-error"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </button>
                            </>
                          ) : (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Options for reply by ${comment.authorHandle}`}
                                  className="inline-flex size-11 items-center justify-center rounded-control text-ink-faint hover:bg-sunken hover:text-ink"
                                >
                                  <MoreHorizontal className="size-4" aria-hidden="true" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  onSelect={() =>
                                    onRequestReport({
                                      type: "comment",
                                      id: comment.id,
                                      authorHandle: comment.authorHandle,
                                    })
                                  }
                                >
                                  <Flag aria-hidden="true" />
                                  Report reply
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onSelect={() =>
                                    onRequestBlockUser({ handle: comment.authorHandle, commentId: comment.id })
                                  }
                                >
                                  <Ban aria-hidden="true" />
                                  Block {comment.authorHandle}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {commentsHasMore ? (
                <div className="mt-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={commentsLoading}
                    onClick={() => loadComments(comments.length, true)}
                  >
                    Load more replies
                  </Button>
                </div>
              ) : null}

              {/* Add reply form */}
              <form onSubmit={handleSubmitReply} className="mt-4 flex flex-col gap-2">
                <label className="sr-only" htmlFor={`reply-${post.id}`}>
                  Write a supportive reply
                </label>
                <textarea
                  id={`reply-${post.id}`}
                  rows={2}
                  maxLength={COMMENT_MAX_LENGTH}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Offer gentle support or share what resonated…"
                  className="w-full rounded-control border border-line-strong/70 bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:border-primary"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs tabular-nums text-ink-faint">
                    {replyText.length} / {COMMENT_MAX_LENGTH.toLocaleString()}
                  </span>
                  <Button type="submit" size="sm" loading={replySubmitting} disabled={!replyText.trim()}>
                    Reply
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      ) : null}
    </Card>
  );
}
