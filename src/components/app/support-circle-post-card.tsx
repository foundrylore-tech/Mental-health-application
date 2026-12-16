"use client";

import { Flag, MessageSquare, Pencil, Send, Trash2 } from "lucide-react";
import { useCallback, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContentWarning } from "@/components/ui/content-warning";
import { Input } from "@/components/ui/input";
import { SkeletonText } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import type { CommunityPostType } from "@/lib/community/constants";
import {
  CIRCLE_COMMENT_MAX_LENGTH,
  CIRCLE_CONTENT_WARNING_MAX_LENGTH,
  CIRCLE_POST_MAX_LENGTH,
  CIRCLE_POST_TYPES,
  type CircleMemberRole,
} from "@/lib/support-circles/constants";
import type { CircleCommentDTO, CirclePostDTO } from "@/lib/support-circles/server";
import type { CircleReportTarget } from "./support-circle-dialogs";

function formatRelative(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function roleLabel(role: CircleMemberRole) {
  if (role === "owner") return "Circle owner";
  if (role === "moderator") return "Circle mod";
  return null;
}

function postTypeLabel(postType: CommunityPostType) {
  return CIRCLE_POST_TYPES.find((t) => t.value === postType)?.label ?? postType;
}

export function SupportCirclePostCard({
  circleId,
  post,
  archived,
  onPostUpdated,
  onRequestDeletePost,
  onRequestReport,
}: {
  circleId: string;
  post: CirclePostDTO;
  archived: boolean;
  onPostUpdated: (updated: CirclePostDTO) => void;
  onRequestDeletePost: (post: CirclePostDTO) => void;
  onRequestReport: (target: CircleReportTarget) => void;
}) {
  const { toast } = useToast();

  // Edit post state
  const [editing, setEditing] = useState(false);
  const [editType, setEditType] = useState<CommunityPostType>(post.postType);
  const [editContent, setEditContent] = useState(post.content);
  const [editHasWarning, setEditHasWarning] = useState(Boolean(post.contentWarning));
  const [editWarning, setEditWarning] = useState(post.contentWarning ?? "");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Replies state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CircleCommentDTO[]>([]);
  const [commentCount, setCommentCount] = useState(post.commentCount);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [newComment, setNewComment] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentContent, setEditingCommentContent] = useState("");
  const [savingCommentId, setSavingCommentId] = useState<string | null>(null);

  const loadComments = useCallback(
    async (offset = 0, append = false) => {
      setCommentsLoading(true);
      setCommentsError(null);
      try {
        const res = await fetch(
          `/api/support-circles/${encodeURIComponent(circleId)}/comments?postId=${encodeURIComponent(post.id)}&limit=20&offset=${offset}`,
        );
        const data = (await res.json().catch(() => ({}))) as {
          comments?: CircleCommentDTO[];
          hasMore?: boolean;
          error?: string;
        };
        if (!res.ok) {
          setCommentsError(data.error || "Unable to load replies.");
          setCommentsLoading(false);
          return;
        }
        const incoming = data.comments ?? [];
        setComments((prev) => (append ? [...prev, ...incoming] : incoming));
        setCommentsHasMore(Boolean(data.hasMore));
        setCommentsLoading(false);
      } catch {
        setCommentsError("Network error while loading replies.");
        setCommentsLoading(false);
      }
    },
    [circleId, post.id],
  );

  function toggleComments() {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next && comments.length === 0) {
      void loadComments(0, false);
    }
  }

  async function handleSaveEdit(event: FormEvent) {
    event.preventDefault();
    if (savingEdit) return;
    setSavingEdit(true);
    setEditError(null);

    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circleId)}/posts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: post.id,
          postType: editType,
          content: editContent,
          contentWarning: editHasWarning && editWarning.trim() ? editWarning.trim() : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { post?: CirclePostDTO; error?: string };
      if (!res.ok || !data.post) {
        setEditError(data.error || "Unable to save changes.");
        setSavingEdit(false);
        return;
      }

      onPostUpdated(data.post);
      setEditing(false);
      setSavingEdit(false);
      toast({ tone: "success", title: "Circle post updated" });
    } catch {
      setEditError("Network error while saving post.");
      setSavingEdit(false);
    }
  }

  async function handleAddComment(event: FormEvent) {
    event.preventDefault();
    if (!newComment.trim() || postingComment) return;
    setPostingComment(true);

    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circleId)}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id, content: newComment }),
      });
      const data = (await res.json().catch(() => ({}))) as { comment?: CircleCommentDTO; error?: string };
      if (!res.ok || !data.comment) {
        toast({ tone: "error", title: "Could not post reply", description: data.error });
        setPostingComment(false);
        return;
      }

      setComments((prev) => [...prev, data.comment!]);
      setCommentCount((c) => c + 1);
      setNewComment("");
      setPostingComment(false);
      toast({ tone: "success", title: "Reply shared with circle" });
    } catch {
      toast({ tone: "error", title: "Could not post reply", description: "Please try again." });
      setPostingComment(false);
    }
  }

  async function handleSaveCommentEdit(commentId: string) {
    if (savingCommentId || !editingCommentContent.trim()) return;
    setSavingCommentId(commentId);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circleId)}/comments`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: commentId, content: editingCommentContent }),
      });
      const data = (await res.json().catch(() => ({}))) as { comment?: CircleCommentDTO; error?: string };
      if (!res.ok || !data.comment) {
        toast({ tone: "error", title: "Could not update reply", description: data.error });
        setSavingCommentId(null);
        return;
      }
      setComments((prev) => prev.map((c) => (c.id === commentId ? data.comment! : c)));
      setEditingCommentId(null);
      setSavingCommentId(null);
    } catch {
      toast({ tone: "error", title: "Could not update reply", description: "Please try again." });
      setSavingCommentId(null);
    }
  }

  async function handleDeleteComment(commentId: string) {
    try {
      const res = await fetch(
        `/api/support-circles/${encodeURIComponent(circleId)}/comments?id=${encodeURIComponent(commentId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        toast({ tone: "error", title: "Could not delete reply" });
        return;
      }
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentCount((c) => Math.max(0, c - 1));
      toast({ tone: "info", title: "Reply deleted" });
    } catch {
      toast({ tone: "error", title: "Could not delete reply" });
    }
  }

  const authorRole = roleLabel(post.authorCircleRole);

  return (
    <Card as="article" variant="flat" className="flex flex-col gap-4">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={post.authorHandle} tone="lavender" size="sm" decorative />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">
              {post.authorHandle}
              {post.isOwn ? <span className="ml-1.5 text-xs font-normal text-ink-faint">(you)</span> : null}
              {authorRole ? <span className="ml-1.5 text-xs font-medium text-lavender-ink">· {authorRole}</span> : null}
            </p>
            <p className="text-xs text-ink-faint">
              <span>{postTypeLabel(post.postType)}</span>
              {" · "}
              <time dateTime={post.createdAt} className="tabular-nums">
                {formatRelative(post.createdAt)}
              </time>
              {post.edited ? " · Edited" : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {post.isOwn && !archived ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Edit post"
                onClick={() => {
                  setEditType(post.postType);
                  setEditContent(post.content);
                  setEditHasWarning(Boolean(post.contentWarning));
                  setEditWarning(post.contentWarning ?? "");
                  setEditError(null);
                  setEditing((v) => !v);
                }}
              >
                <Pencil className="size-4" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Edit</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Delete post"
                onClick={() => onRequestDeletePost(post)}
              >
                <Trash2 className="size-4 text-urgent" aria-hidden="true" />
              </Button>
            </>
          ) : !post.isOwn ? (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Report post by ${post.authorHandle}`}
              onClick={() =>
                onRequestReport({
                  targetType: "circle_post",
                  targetId: post.id,
                  label: "circle post",
                })
              }
            >
              <Flag className="size-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Report</span>
            </Button>
          ) : null}
        </div>
      </header>

      {editing ? (
        <form onSubmit={handleSaveEdit} className="flex flex-col gap-3 rounded-card border border-line bg-sunken p-4">
          {editError ? <Alert tone="error">{editError}</Alert> : null}
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
            Category
            <select
              value={editType}
              onChange={(e) => setEditType(e.target.value as CommunityPostType)}
              className="h-10 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
            >
              {CIRCLE_POST_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <Textarea
            label="Edit post"
            rows={4}
            maxLength={CIRCLE_POST_MAX_LENGTH}
            value={editContent}
            onChange={(e) => setEditContent(e.target.value)}
            required
          />
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
            <input
              type="checkbox"
              checked={editHasWarning}
              onChange={(e) => setEditHasWarning(e.target.checked)}
              className="size-4 accent-primary"
            />
            Add a content warning
          </label>
          {editHasWarning ? (
            <Input
              label="Content warning label"
              maxLength={CIRCLE_CONTENT_WARNING_MAX_LENGTH}
              value={editWarning}
              onChange={(e) => setEditWarning(e.target.value)}
            />
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button type="submit" size="sm" loading={savingEdit} disabled={!editContent.trim()}>
              Save changes
            </Button>
          </div>
        </form>
      ) : post.contentWarning ? (
        <ContentWarning label={post.contentWarning}>
          <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed text-ink">
            {post.content}
          </p>
        </ContentWarning>
      ) : (
        <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed text-ink">
          {post.content}
        </p>
      )}

      <div className="flex items-center justify-between border-t border-line/70 pt-3">
        <button
          type="button"
          onClick={toggleComments}
          aria-expanded={commentsOpen}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
        >
          <MessageSquare className="size-4" aria-hidden="true" />
          {commentCount === 0
            ? "Reply"
            : `${commentCount} ${commentCount === 1 ? "reply" : "replies"}`}
        </button>
      </div>

      {commentsOpen ? (
        <section aria-label="Circle replies" className="flex flex-col gap-3 rounded-card bg-sunken/70 p-3.5">
          {commentsLoading && comments.length === 0 ? (
            <SkeletonText lines={3} />
          ) : commentsError ? (
            <Alert tone="error">{commentsError}</Alert>
          ) : comments.length === 0 ? (
            <p className="text-xs text-ink-faint">No replies yet. Offer a gentle response if you feel up to it.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {comments.map((comment) => {
                const isEditingThis = editingCommentId === comment.id;
                const cRole = roleLabel(comment.authorCircleRole);
                return (
                  <li key={comment.id} className="rounded-control border border-line/70 bg-surface p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-ink">
                        {comment.authorHandle}
                        {comment.isOwn ? <span className="ml-1 font-normal text-ink-faint">(you)</span> : null}
                        {cRole ? <span className="ml-1.5 font-medium text-lavender-ink">· {cRole}</span> : null}
                        <span className="ml-1.5 font-normal text-ink-faint">
                          · {formatRelative(comment.createdAt)}
                          {comment.edited ? " · Edited" : ""}
                        </span>
                      </p>
                      <div className="flex items-center gap-1">
                        {comment.isOwn && !archived ? (
                          <>
                            <button
                              type="button"
                              aria-label="Edit reply"
                              onClick={() => {
                                setEditingCommentId(comment.id);
                                setEditingCommentContent(comment.content);
                              }}
                              className="inline-flex size-11 items-center justify-center rounded-full text-ink-faint hover:bg-sunken hover:text-ink"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete reply"
                              onClick={() => void handleDeleteComment(comment.id)}
                              className="inline-flex size-11 items-center justify-center rounded-full text-urgent hover:bg-urgent-soft"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                          </>
                        ) : !comment.isOwn ? (
                          <button
                            type="button"
                            aria-label="Report reply"
                            onClick={() =>
                              onRequestReport({
                                targetType: "circle_comment",
                                targetId: comment.id,
                                label: "circle reply",
                              })
                            }
                            className="inline-flex size-11 items-center justify-center rounded-full text-ink-faint hover:bg-sunken hover:text-ink"
                          >
                            <Flag className="size-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {isEditingThis ? (
                      <div className="mt-2 flex flex-col gap-2">
                        <Textarea
                          label="Edit reply"
                          rows={2}
                          maxLength={CIRCLE_COMMENT_MAX_LENGTH}
                          value={editingCommentContent}
                          onChange={(e) => setEditingCommentContent(e.target.value)}
                        />
                        <div className="flex justify-end gap-2">
                          <Button size="sm" variant="ghost" onClick={() => setEditingCommentId(null)}>
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            loading={savingCommentId === comment.id}
                            onClick={() => void handleSaveCommentEdit(comment.id)}
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">
                        {comment.content}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {commentsHasMore ? (
            <div>
              <Button size="sm" variant="ghost" loading={commentsLoading} onClick={() => void loadComments(comments.length, true)}>
                Load more replies
              </Button>
            </div>
          ) : null}

          {!archived ? (
            <form onSubmit={handleAddComment} className="flex flex-col gap-2 pt-1">
              <Textarea
                label="Write a reply"
                rows={2}
                maxLength={CIRCLE_COMMENT_MAX_LENGTH}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Write a kind, grounded reply…"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs tabular-nums text-ink-faint">
                  {newComment.length} / {CIRCLE_COMMENT_MAX_LENGTH}
                </span>
                <Button type="submit" size="sm" loading={postingComment} disabled={!newComment.trim()}>
                  <Send className="size-3.5" aria-hidden="true" />
                  Reply
                </Button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}
    </Card>
  );
}
