"use client";

import { Archive, CheckCircle2, ClipboardList, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  getReportReasonMeta,
  MODERATION_REASON_MAX_LENGTH,
  type ReportStatus,
} from "@/lib/community/constants";
import {
  getLocalCircleReportActions,
  isHighImpactLocalCircleAction,
} from "@/lib/community/moderation-helpers";
import {
  CIRCLE_DESCRIPTION_MAX_LENGTH,
  CIRCLE_GUIDELINES_MAX_LENGTH,
  CIRCLE_JOIN_POLICIES,
  CIRCLE_MAX_CAPACITY,
  CIRCLE_MIN_CAPACITY,
  CIRCLE_NAME_MAX_LENGTH,
  CIRCLE_TOPICS,
  CIRCLE_VISIBILITIES,
  type CircleJoinPolicy,
  type CircleTopicSlug,
  type CircleVisibility,
} from "@/lib/support-circles/constants";
import type { CircleMemberDTO, SupportCircleDetailDTO } from "@/lib/support-circles/server";
import { cn } from "@/lib/cn";
import { ConfirmActionDialog } from "./community-dialogs";

type CircleReportItem = {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  description: string | null;
  status: ReportStatus;
  escalatedToGlobal: boolean;
  createdAt: string;
  reviewedAt: string | null;
  reviewedByHandle: string | null;
  targetPreview: Record<string, unknown> | null;
};

type CircleActionLogItem = {
  id: string;
  actorHandle: string;
  actionType: string;
  targetType: string;
  targetHandle: string | null;
  reason: string;
  createdAt: string;
};

function formatDateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function SupportCircleModerationPanel({
  circle,
  members,
  onCircleChanged,
}: {
  circle: SupportCircleDetailDTO;
  members: CircleMemberDTO[];
  onCircleChanged: () => Promise<void>;
}) {
  const { toast } = useToast();
  const isOwner = circle.viewerRole === "owner";
  const isArchived = Boolean(circle.archivedAt);

  const [statusFilter, setStatusFilter] = useState<ReportStatus | "all">("pending");
  const [reports, setReports] = useState<CircleReportItem[]>([]);
  const [actions, setActions] = useState<CircleActionLogItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [actionType, setActionType] = useState<string>("mark_under_review");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Settings form state (owner only)
  const [name, setName] = useState(circle.name);
  const [description, setDescription] = useState(circle.description);
  const [guidelines, setGuidelines] = useState(circle.guidelines);
  const [topic, setTopic] = useState<CircleTopicSlug>(circle.topic);
  const [visibility, setVisibility] = useState<CircleVisibility>(circle.visibility);
  const [joinPolicy, setJoinPolicy] = useState<CircleJoinPolicy>(circle.joinPolicy);
  const [memberLimit, setMemberLimit] = useState<number>(circle.memberLimit);
  const [savingSettings, setSavingSettings] = useState(false);

  const [transferHandle, setTransferHandle] = useState("");
  const [transferring, setTransferring] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [confirmRemoveContent, setConfirmRemoveContent] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmTransfer, setConfirmTransfer] = useState(false);

  const fetchModerationData = useCallback(
    async (filter: ReportStatus | "all") => {
      const res = await fetch(
        `/api/support-circles/${encodeURIComponent(circle.id)}/moderation?status=${encodeURIComponent(filter)}`,
      );
      const data = (await res.json().catch(() => ({}))) as {
        reports?: CircleReportItem[];
        actions?: CircleActionLogItem[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Unable to load circle moderation.");
      }
      return data;
    },
    [circle.id],
  );

  const loadModeration = useCallback(
    async (filter: ReportStatus | "all") => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchModerationData(filter);
        const nextReports = data.reports ?? [];
        setReports(nextReports);
        setActions(data.actions ?? []);
        setSelectedId((prev) => (prev && nextReports.some((r) => r.id === prev) ? prev : nextReports[0]?.id ?? null));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load circle moderation.");
      } finally {
        setLoading(false);
      }
    },
    [fetchModerationData],
  );

  useEffect(() => {
    let active = true;
    fetchModerationData(statusFilter)
      .then((data) => {
        if (!active) return;
        const nextReports = data.reports ?? [];
        setReports(nextReports);
        setActions(data.actions ?? []);
        setSelectedId((prev) => (prev && nextReports.some((r) => r.id === prev) ? prev : nextReports[0]?.id ?? null));
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load circle moderation.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchModerationData, statusFilter]);

  function handleStatusFilterChange(nextFilter: ReportStatus | "all") {
    if (nextFilter === statusFilter) return;
    setLoading(true);
    setError(null);
    setReason("");
    setStatusFilter(nextFilter);
  }

  function handleSelectReport(id: string) {
    setSelectedId(id);
    setReason("");
  }

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedId) ?? null,
    [reports, selectedId],
  );

  const availableActions = useMemo(() => {
    if (!selectedReport) return [];
    const targetStatus =
      typeof selectedReport.targetPreview?.status === "string"
        ? selectedReport.targetPreview.status
        : null;
    return getLocalCircleReportActions({
      targetType: selectedReport.targetType,
      reportStatus: selectedReport.status,
      escalatedToGlobal: selectedReport.escalatedToGlobal,
      targetStatus,
    });
  }, [selectedReport]);

  const effectiveAction = availableActions.some((a) => a.value === actionType)
    ? actionType
    : (availableActions[0]?.value ?? "mark_under_review");

  async function executeModerationSubmit() {
    if (!selectedReport || !reason.trim() || submitting) return;
    setSubmitting(true);

    const targetType =
      effectiveAction === "mark_under_review" ||
      effectiveAction === "dismiss_report" ||
      effectiveAction === "escalate_report"
        ? "circle_report"
        : selectedReport.targetType;
    const targetId =
      targetType === "circle_report" ? selectedReport.id : selectedReport.targetId;

    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}/moderation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionType: effectiveAction,
          targetType,
          targetId,
          reportId: selectedReport.id,
          reason: reason.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not record action", description: data.error });
        setSubmitting(false);
        return;
      }
      setConfirmRemoveContent(false);
      setReason("");
      setSubmitting(false);
      toast({ tone: "success", title: "Circle moderation decision recorded" });
      await Promise.all([loadModeration(statusFilter), onCircleChanged()]);
    } catch {
      toast({ tone: "error", title: "Could not record action", description: "Please try again." });
      setSubmitting(false);
    }
  }

  function handleModerationSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedReport || !reason.trim() || availableActions.length === 0) return;
    if (isHighImpactLocalCircleAction(effectiveAction)) {
      setConfirmRemoveContent(true);
      return;
    }
    void executeModerationSubmit();
  }

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    if (!isOwner || savingSettings) return;
    setSavingSettings(true);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          guidelines,
          topic,
          visibility,
          joinPolicy: visibility === "private" || visibility === "unlisted" ? "invite_only" : joinPolicy,
          memberLimit,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not update circle", description: data.error });
        setSavingSettings(false);
        return;
      }
      setSavingSettings(false);
      toast({ tone: "success", title: "Circle settings updated" });
      await onCircleChanged();
    } catch {
      toast({ tone: "error", title: "Could not update circle" });
      setSavingSettings(false);
    }
  }

  function handleTransferOwnershipSubmit(event: FormEvent) {
    event.preventDefault();
    if (!isOwner || !transferHandle || transferring) return;
    setConfirmTransfer(true);
  }

  async function executeTransferOwnership() {
    if (!isOwner || !transferHandle || transferring) return;
    setTransferring(true);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "transfer_ownership",
          targetHandle: transferHandle,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not transfer ownership", description: data.error });
        setTransferring(false);
        return;
      }
      setConfirmTransfer(false);
      setTransferring(false);
      toast({ tone: "success", title: `Ownership transferred to ${transferHandle}` });
      await onCircleChanged();
    } catch {
      toast({ tone: "error", title: "Could not transfer ownership" });
      setTransferring(false);
    }
  }

  async function executeArchiveCircle() {
    if (!isOwner || archiving) return;
    setArchiving(true);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "archive" }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not archive circle", description: data.error });
        setArchiving(false);
        return;
      }
      setConfirmArchive(false);
      setArchiving(false);
      toast({ tone: "info", title: "Support Circle archived" });
      await onCircleChanged();
    } catch {
      toast({ tone: "error", title: "Could not archive circle" });
      setArchiving(false);
    }
  }

  const eligibleSuccessors = members.filter((m) => !m.isSelf && m.role !== "owner");

  return (
    <div className="flex flex-col gap-6">
      <Card as="section" variant="flat" aria-labelledby="circle-mod-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle as="h2" id="circle-mod-heading">
              Circle safety queue
            </CardTitle>
            <CardDescription className="mt-1">
              Reporter identities stay hidden to protect circle members. Severe reports are also shared with Calma safety moderators.
            </CardDescription>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void loadModeration(statusFilter)} disabled={loading}>
            <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
            Refresh
          </Button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(["pending", "under_review", "actioned", "dismissed", "all"] as const).map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={statusFilter === status}
              onClick={() => handleStatusFilterChange(status)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium transition-colors",
                statusFilter === status
                  ? "border-lavender/40 bg-lavender-soft text-lavender-ink"
                  : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
              )}
            >
              {status === "under_review" ? "Under review" : status.charAt(0).toUpperCase() + status.slice(1)}
            </button>
          ))}
        </div>

        {loading ? (
          <div role="status" aria-label="Loading circle moderation queue" className="mt-4 grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <Card variant="flat">
              <SkeletonText lines={4} />
            </Card>
            <Card variant="flat">
              <Skeleton className="h-5 w-40" />
              <SkeletonText lines={4} className="mt-3" />
            </Card>
          </div>
        ) : error ? (
          <Alert tone="error" className="mt-4" title="Could not load circle moderation queue">
            <p>{error}</p>
            <div className="mt-3">
              <Button size="sm" variant="secondary" onClick={() => void loadModeration(statusFilter)}>
                Try again
              </Button>
            </div>
          </Alert>
        ) : reports.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              tone="lavender"
              icon={<ShieldCheck />}
              title="No circle reports in this view"
              description="Reported posts, replies, or members inside this circle appear here without revealing who reported them."
            />
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <ul className="divide-y divide-line rounded-card border border-line bg-surface">
              {reports.map((report) => {
                const reasonMeta = getReportReasonMeta(report.reason);
                return (
                  <li key={report.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectReport(report.id)}
                      aria-current={selectedReport?.id === report.id ? "true" : undefined}
                      className={cn(
                        "flex w-full flex-col gap-1 px-3.5 py-3 text-left text-xs transition-colors",
                        selectedReport?.id === report.id ? "bg-lavender-soft/60" : "hover:bg-sunken",
                      )}
                    >
                      <span className="font-semibold text-ink">{reasonMeta?.label ?? report.reason}</span>
                      <span className="text-ink-soft">
                        {report.targetType.replace("_", " ")} · {report.status}
                        {report.escalatedToGlobal ? " · Escalated" : ""}
                      </span>
                      <span className="text-ink-faint">{formatDateTime(report.createdAt)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {selectedReport ? (
              <div className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {getReportReasonMeta(selectedReport.reason)?.label ?? selectedReport.reason}
                  </p>
                  <p className="mt-1 text-xs text-ink-faint">
                    Anonymous circle report · {formatDateTime(selectedReport.createdAt)}
                    {selectedReport.escalatedToGlobal ? " · Escalated to Calma safety team" : ""}
                  </p>
                </div>

                {selectedReport.description ? (
                  <div className="rounded-control bg-sunken p-3 text-sm text-ink">
                    <p className="text-xs font-semibold text-ink-soft">Report note</p>
                    <p className="mt-1 whitespace-pre-wrap">{selectedReport.description}</p>
                  </div>
                ) : null}

                {selectedReport.targetPreview ? (
                  <div className="rounded-control border border-line bg-sunken/50 p-3 text-sm text-ink">
                    <p className="text-xs font-semibold text-ink-faint">
                      Target: {String(selectedReport.targetPreview.authorHandle ?? selectedReport.targetPreview.name ?? selectedReport.targetType)}
                    </p>
                    {typeof selectedReport.targetPreview.content === "string" ? (
                      <p className="mt-1.5 whitespace-pre-wrap">{selectedReport.targetPreview.content}</p>
                    ) : null}
                  </div>
                ) : null}

                {availableActions.length === 0 ? (
                  <Alert tone="info" title="Report closed">
                    <p>This circle report has already been reviewed and closed.</p>
                  </Alert>
                ) : (
                  <form onSubmit={handleModerationSubmit} className="flex flex-col gap-3 border-t border-line pt-3">
                    <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
                      Decision
                      <select
                        value={effectiveAction}
                        onChange={(e) => setActionType(e.target.value)}
                        className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
                      >
                        {availableActions.map((a) => (
                          <option key={a.value} value={a.value}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Input
                      label="Moderation reason"
                      maxLength={MODERATION_REASON_MAX_LENGTH}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Reason for the circle audit log…"
                      required
                    />
                    <div className="flex justify-end">
                      <Button type="submit" size="sm" loading={submitting} disabled={!reason.trim()}>
                        <CheckCircle2 className="size-4" aria-hidden="true" />
                        Save decision
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            ) : null}
          </div>
        )}
      </Card>

      <Card as="section" variant="flat" aria-labelledby="circle-audit-heading">
        <div className="flex items-center gap-2">
          <ClipboardList className="size-5 text-lavender-ink" aria-hidden="true" />
          <CardTitle as="h2" id="circle-audit-heading" className="text-lg">
            Circle audit log ({actions.length})
          </CardTitle>
        </div>
        {actions.length === 0 ? (
          <CardDescription className="mt-2">No circle moderation actions recorded yet.</CardDescription>
        ) : (
          <ul className="mt-3 divide-y divide-line text-sm">
            {actions.slice(0, 15).map((a) => (
              <li key={a.id} className="py-2.5">
                <p className="font-medium text-ink">
                  {a.actorHandle} · {a.actionType.replace(/_/g, " ")}
                  {a.targetHandle ? ` · ${a.targetHandle}` : ""}
                </p>
                <p className="mt-0.5 text-xs text-ink-soft">
                  {a.reason} · {formatDateTime(a.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {isOwner && !isArchived ? (
        <Card as="section" variant="flat" aria-labelledby="circle-settings-heading">
          <CardTitle as="h2" id="circle-settings-heading">
            Circle settings (owner)
          </CardTitle>
          <form onSubmit={handleSaveSettings} className="mt-4 flex flex-col gap-4">
            <Input
              label="Circle name"
              maxLength={CIRCLE_NAME_MAX_LENGTH}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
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
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
                Capacity ({Math.max(CIRCLE_MIN_CAPACITY, circle.memberCount)}–{CIRCLE_MAX_CAPACITY})
                <select
                  value={memberLimit}
                  onChange={(e) => setMemberLimit(Number(e.target.value))}
                  className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
                >
                  {Array.from(
                    { length: CIRCLE_MAX_CAPACITY - CIRCLE_MIN_CAPACITY + 1 },
                    (_, i) => CIRCLE_MIN_CAPACITY + i,
                  )
                    .filter((n) => n >= circle.memberCount)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n} members
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
                Visibility
                <select
                  value={visibility}
                  onChange={(e) => {
                    const nextVis = e.target.value as CircleVisibility;
                    setVisibility(nextVis);
                    if (nextVis === "private" || nextVis === "unlisted") setJoinPolicy("invite_only");
                  }}
                  className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
                >
                  {CIRCLE_VISIBILITIES.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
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
              </label>
            </div>
            <Textarea
              label="Description"
              rows={3}
              maxLength={CIRCLE_DESCRIPTION_MAX_LENGTH}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
            <Textarea
              label="Circle guidelines"
              rows={3}
              maxLength={CIRCLE_GUIDELINES_MAX_LENGTH}
              value={guidelines}
              onChange={(e) => setGuidelines(e.target.value)}
              required
            />
            <div className="flex justify-end">
              <Button type="submit" loading={savingSettings}>
                Save circle settings
              </Button>
            </div>
          </form>

          <div className="mt-6 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
            <form onSubmit={handleTransferOwnershipSubmit} className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
                Transfer ownership
                <select
                  value={transferHandle}
                  onChange={(e) => setTransferHandle(e.target.value)}
                  disabled={eligibleSuccessors.length === 0}
                  className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
                >
                  <option value="">
                    {eligibleSuccessors.length === 0 ? "No other active members yet" : "Select an active peer…"}
                  </option>
                  {eligibleSuccessors.map((m) => (
                    <option key={m.handle} value={m.handle}>
                      {m.handle} ({m.role})
                    </option>
                  ))}
                </select>
              </label>
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                loading={transferring}
                disabled={!transferHandle || eligibleSuccessors.length === 0}
              >
                Transfer ownership
              </Button>
            </form>

            <div className="flex flex-col justify-between gap-2 rounded-card border border-urgent/25 bg-urgent-soft/50 p-3.5">
              <div className="flex items-start gap-2 text-xs text-urgent-ink">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>Archiving turns this circle read-only and notifies members. It cannot be undone.</p>
              </div>
              <Button size="sm" variant="urgent" loading={archiving} onClick={() => setConfirmArchive(true)}>
                <Archive className="size-4" aria-hidden="true" />
                Archive circle
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      <ConfirmActionDialog
        open={confirmRemoveContent}
        title="Remove this content permanently?"
        description="Removed content is hidden permanently inside this Support Circle and logged in the circle audit trail."
        confirmLabel="Remove content"
        confirmTone="urgent"
        loading={submitting}
        onConfirm={() => void executeModerationSubmit()}
        onClose={() => setConfirmRemoveContent(false)}
      />

      <ConfirmActionDialog
        open={confirmArchive}
        title="Archive this Support Circle?"
        description="Archiving turns this Support Circle permanently read-only and notifies active members. This action cannot be undone."
        confirmLabel="Archive circle"
        confirmTone="urgent"
        loading={archiving}
        onConfirm={() => void executeArchiveCircle()}
        onClose={() => setConfirmArchive(false)}
      />

      <ConfirmActionDialog
        open={confirmTransfer}
        title={`Transfer ownership to ${transferHandle}?`}
        description={`${transferHandle} will become the owner of this circle, and your role will change to standard member.`}
        confirmLabel="Transfer ownership"
        confirmTone="primary"
        loading={transferring}
        onConfirm={() => void executeTransferOwnership()}
        onClose={() => setConfirmTransfer(false)}
      />
    </div>
  );
}
