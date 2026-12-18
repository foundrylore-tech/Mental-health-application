"use client";

import { CheckCircle2, ClipboardList, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  getModerationActionLabel,
  getPostTypeMeta,
  getReportReasonMeta,
  getTopicMeta,
  MODERATION_NOTE_MAX_LENGTH,
  MODERATION_REASON_MAX_LENGTH,
  type ModerationActionType,
  type ReportStatus,
} from "@/lib/community/constants";
import {
  getCommunityReportActions,
  getGlobalCircleReportActions,
  isHighImpactCommunityAction,
  isHighImpactGlobalCircleAction,
  type GlobalCircleActionType,
} from "@/lib/community/moderation-helpers";
import { cn } from "@/lib/cn";
import { ConfirmActionDialog } from "./community-dialogs";

type ReportTargetPreview =
  | {
      kind: "post";
      authorHandle: string;
      accountStatus: string | null;
      content: string;
      contentWarning?: string | null;
      status: string;
      topic: string;
      postType: string;
      createdAt: string;
    }
  | {
      kind: "comment";
      authorHandle: string;
      accountStatus: string | null;
      content: string;
      status: string;
      postId: string;
      createdAt: string;
    }
  | {
      kind: "user";
      authorHandle: string;
      accountStatus: string | null;
    };

type ModerationReportItem = {
  id: string;
  targetType: "post" | "comment" | "user";
  targetId: string;
  reason: string;
  description: string | null;
  status: ReportStatus;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  reporterHandle: string;
  reviewedByHandle: string | null;
  targetPreview: ReportTargetPreview | null;
};

type ModerationActionLogItem = {
  id: string;
  moderatorHandle: string;
  actionType: ModerationActionType;
  targetType: "post" | "comment" | "user" | "report";
  targetId: string;
  targetHandle: string | null;
  reportId: string | null;
  reason: string;
  internalNote: string | null;
  createdAt: string;
};

type EscalatedCircleReportItem = {
  id: string;
  circleId: string;
  circleName: string;
  targetType: "circle" | "circle_post" | "circle_comment" | "circle_member";
  targetId: string;
  reason: string;
  description: string | null;
  status: ReportStatus;
  createdAt: string;
  reviewedAt: string | null;
  reporterHandle: string;
  reviewedByHandle: string | null;
  targetPreview: {
    kind?: string;
    authorHandle?: string;
    content?: string;
    status?: string;
    name?: string;
    archivedAt?: string | null;
    createdAt?: string;
  } | null;
};

const REPORT_FILTERS: Array<{ value: ReportStatus | "all"; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "under_review", label: "Under review" },
  { value: "actioned", label: "Actioned" },
  { value: "dismissed", label: "Dismissed" },
  { value: "all", label: "All" },
];

function formatDateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function statusLabel(status: ReportStatus) {
  switch (status) {
    case "pending":
      return "Pending review";
    case "under_review":
      return "Under review";
    case "actioned":
      return "Actioned";
    case "dismissed":
      return "Dismissed";
  }
}

function actionLabel(type: string) {
  return getModerationActionLabel(type);
}

export function ModerationDashboard({
  viewerRole,
  viewerHandle,
}: {
  viewerRole: "moderator" | "admin";
  viewerHandle: string;
}) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"queue" | "circles" | "audit">("queue");
  const [statusFilter, setStatusFilter] = useState<ReportStatus | "all">("pending");
  const [reports, setReports] = useState<ModerationReportItem[]>([]);
  const [circleReports, setCircleReports] = useState<EscalatedCircleReportItem[]>([]);
  const [actions, setActions] = useState<ModerationActionLogItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedCircleReportId, setSelectedCircleReportId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Action form state
  const [selectedAction, setSelectedAction] = useState<ModerationActionType>("mark_under_review");
  const [selectedCircleAction, setSelectedCircleAction] = useState<GlobalCircleActionType>("mark_under_review");
  const [reason, setReason] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);
  const [confirmHighImpact, setConfirmHighImpact] = useState(false);
  const [confirmCircleHighImpact, setConfirmCircleHighImpact] = useState(false);

  const fetchModerationQueue = useCallback(async (filter: ReportStatus | "all") => {
    const res = await fetch(`/api/moderation/reports?status=${encodeURIComponent(filter)}&limit=30`);
    const data = (await res.json().catch(() => ({}))) as {
      reports?: ModerationReportItem[];
      circleReports?: EscalatedCircleReportItem[];
      actions?: ModerationActionLogItem[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Unable to load moderation queue.");
    }
    return data;
  }, []);

  const loadModerationData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchModerationQueue(statusFilter);
      const nextReports = data.reports ?? [];
      const nextCircleReports = data.circleReports ?? [];
      setReports(nextReports);
      setCircleReports(nextCircleReports);
      setActions(data.actions ?? []);
      setSelectedId((prev) => (prev && nextReports.some((r) => r.id === prev) ? prev : nextReports[0]?.id ?? null));
      setSelectedCircleReportId((prev) =>
        prev && nextCircleReports.some((r) => r.id === prev) ? prev : nextCircleReports[0]?.id ?? null,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load moderation queue.");
    } finally {
      setLoading(false);
    }
  }, [fetchModerationQueue, statusFilter]);

  useEffect(() => {
    let active = true;
    fetchModerationQueue(statusFilter)
      .then((data) => {
        if (!active) return;
        const nextReports = data.reports ?? [];
        const nextCircleReports = data.circleReports ?? [];
        setReports(nextReports);
        setCircleReports(nextCircleReports);
        setActions(data.actions ?? []);
        setSelectedId((prev) => (prev && nextReports.some((r) => r.id === prev) ? prev : nextReports[0]?.id ?? null));
        setSelectedCircleReportId((prev) =>
          prev && nextCircleReports.some((r) => r.id === prev) ? prev : nextCircleReports[0]?.id ?? null,
        );
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load moderation queue.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchModerationQueue, statusFilter]);

  function handleStatusFilterChange(nextFilter: ReportStatus | "all") {
    if (nextFilter === statusFilter) return;
    setLoading(true);
    setError(null);
    setReason("");
    setInternalNote("");
    setStatusFilter(nextFilter);
  }

  function handleSelectReport(id: string) {
    setSelectedId(id);
    setReason("");
    setInternalNote("");
  }

  function handleSelectCircleReport(id: string) {
    setSelectedCircleReportId(id);
    setReason("");
    setInternalNote("");
  }

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedId) ?? null,
    [reports, selectedId],
  );

  const selectedCircleReport = useMemo(
    () => circleReports.find((r) => r.id === selectedCircleReportId) ?? null,
    [circleReports, selectedCircleReportId],
  );

  const availableCircleActions = useMemo(() => {
    if (!selectedCircleReport) return [];
    return getGlobalCircleReportActions({
      targetType: selectedCircleReport.targetType,
      reportStatus: selectedCircleReport.status,
      targetStatus: selectedCircleReport.targetPreview?.status ?? null,
      circleArchived: Boolean(selectedCircleReport.targetPreview?.archivedAt),
    });
  }, [selectedCircleReport]);

  const effectiveCircleAction: GlobalCircleActionType = availableCircleActions.some(
    (a) => a.value === selectedCircleAction,
  )
    ? selectedCircleAction
    : (availableCircleActions[0]?.value ?? "mark_under_review");

  const availableActions = useMemo(() => {
    if (!selectedReport) return [];
    const targetStatus =
      selectedReport.targetPreview?.kind === "post" || selectedReport.targetPreview?.kind === "comment"
        ? selectedReport.targetPreview.status
        : null;
    return getCommunityReportActions({
      targetType: selectedReport.targetType,
      targetStatus,
      reportStatus: selectedReport.status,
    });
  }, [selectedReport]);

  const effectiveAction = availableActions.some((a) => a.value === selectedAction)
    ? selectedAction
    : (availableActions[0]?.value ?? "mark_under_review");

  async function executeAction() {
    if (!selectedReport || submittingAction) return;
    setSubmittingAction(true);

    const targetType =
      effectiveAction === "mark_under_review" || effectiveAction === "dismiss_report"
        ? "report"
        : selectedReport.targetType;
    const targetId =
      effectiveAction === "mark_under_review" || effectiveAction === "dismiss_report"
        ? selectedReport.id
        : selectedReport.targetId;

    try {
      const res = await fetch("/api/moderation/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionType: effectiveAction,
          targetType,
          targetId,
          reportId: selectedReport.id,
          reason: reason.trim(),
          internalNote: internalNote.trim() ? internalNote.trim() : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Action failed", description: data.error });
        setSubmittingAction(false);
        return;
      }

      setConfirmHighImpact(false);
      setReason("");
      setInternalNote("");
      setSubmittingAction(false);
      toast({
        tone: "success",
        title: "Moderation action recorded",
        description: `${actionLabel(effectiveAction)} was logged to the audit trail.`,
      });
      await loadModerationData();
    } catch {
      toast({ tone: "error", title: "Action failed", description: "Please try again." });
      setSubmittingAction(false);
    }
  }

  function handleActionFormSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedReport || !reason.trim() || availableActions.length === 0) return;
    if (isHighImpactCommunityAction(effectiveAction)) {
      setConfirmHighImpact(true);
      return;
    }
    void executeAction();
  }

  async function executeCircleAction() {
    if (!selectedCircleReport || !reason.trim() || submittingAction) return;
    setSubmittingAction(true);

    const targetType =
      effectiveCircleAction === "mark_under_review" || effectiveCircleAction === "dismiss_report"
        ? "circle_report"
        : effectiveCircleAction === "archive_circle"
          ? "circle"
          : selectedCircleReport.targetType;
    const targetId =
      targetType === "circle_report"
        ? selectedCircleReport.id
        : targetType === "circle"
          ? selectedCircleReport.circleId
          : selectedCircleReport.targetId;

    try {
      const res = await fetch("/api/moderation/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionType: effectiveCircleAction,
          circleId: selectedCircleReport.circleId,
          targetType,
          targetId,
          reportId: selectedCircleReport.id,
          reason: reason.trim(),
          internalNote: internalNote.trim() ? internalNote.trim() : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Circle moderation failed", description: data.error });
        setSubmittingAction(false);
        return;
      }

      setConfirmCircleHighImpact(false);
      setReason("");
      setInternalNote("");
      setSubmittingAction(false);
      toast({ tone: "success", title: "Escalated circle decision recorded" });
      await loadModerationData();
    } catch {
      toast({ tone: "error", title: "Action failed", description: "Please try again." });
      setSubmittingAction(false);
    }
  }

  function handleCircleActionFormSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedCircleReport || !reason.trim() || availableCircleActions.length === 0) return;
    if (isHighImpactGlobalCircleAction(effectiveCircleAction)) {
      setConfirmCircleHighImpact(true);
      return;
    }
    void executeCircleAction();
  }

  return (
    <div className="mx-auto w-full max-w-[960px]">
      <PageHeader
        eyebrow={`Moderation · ${viewerRole === "admin" ? "Admin" : "Moderator"} (${viewerHandle})`}
        title="Safety & moderation"
        tone="sky"
        description="Review community reports carefully and record transparent decisions. Private journals, mood history, and emails are never accessible here."
      >
        <div className="mt-4">
          <Button variant="secondary" size="sm" onClick={() => loadModerationData()} disabled={loading}>
            <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </PageHeader>

      <Alert tone="info" title="Privacy boundary enforced" className="mb-6">
        <p>
          Moderators see only reported Community posts, escalated Support Circle reports, pseudonymous handles, and report notes. Personal journals, mood check-ins, and account emails remain strictly isolated.
        </p>
      </Alert>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "queue" | "circles" | "audit")}>
        <TabsList>
          <TabsTrigger value="queue">
            <ShieldAlert className="mr-1.5 size-4" aria-hidden="true" />
            Report queue
          </TabsTrigger>
          <TabsTrigger value="circles">
            <ShieldAlert className="mr-1.5 size-4" aria-hidden="true" />
            Escalated circles ({circleReports.length})
          </TabsTrigger>
          <TabsTrigger value="audit">
            <ClipboardList className="mr-1.5 size-4" aria-hidden="true" />
            Audit history ({actions.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="queue" className="mt-5">
          {/* Status filter row */}
          <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter reports by status">
            {REPORT_FILTERS.map((f) => {
              const active = statusFilter === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleStatusFilterChange(f.value)}
                  className={cn(
                    "inline-flex min-h-10 items-center rounded-control border px-3.5 text-sm font-medium transition-colors",
                    active
                      ? "border-sky/40 bg-sky-soft text-sky-ink"
                      : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                  )}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {loading ? (
            <div role="status" aria-label="Loading moderation reports" className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
              <Card variant="flat">
                <SkeletonText lines={5} />
              </Card>
              <Card variant="flat">
                <Skeleton className="h-6 w-48" />
                <SkeletonText lines={6} className="mt-4" />
              </Card>
            </div>
          ) : error ? (
            <Alert tone="error" title="Could not load moderation queue">
              <p>{error}</p>
              <div className="mt-3">
                <Button size="sm" variant="secondary" onClick={() => loadModerationData()}>
                  Try again
                </Button>
              </div>
            </Alert>
          ) : reports.length === 0 ? (
            <EmptyState
              tone="sky"
              icon={<ShieldCheck />}
              title="Your community is currently clear"
              description="Your community is currently clear. Thank you for helping keep it supportive."
              action={
                statusFilter !== "pending" ? (
                  <Button variant="secondary" onClick={() => handleStatusFilterChange("pending")}>
                    View pending queue
                  </Button>
                ) : (
                  <Link
                    href="/community"
                    className="inline-flex min-h-11 items-center rounded-control border border-line-strong/60 bg-surface px-4 text-sm font-medium text-ink hover:bg-sunken"
                  >
                    Back to Community
                  </Link>
                )
              }
            />
          ) : (
            <div className="grid gap-5 lg:grid-cols-[20.5rem_minmax(0,1fr)] lg:items-start">
              {/* Queue List */}
              <Card variant="flat" padding="none" className="overflow-hidden">
                <ul className="divide-y divide-line" aria-label="Reported items">
                  {reports.map((report) => {
                    const selected = report.id === selectedReport?.id;
                    const reasonMeta = getReportReasonMeta(report.reason);
                    return (
                      <li key={report.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectReport(report.id)}
                          aria-current={selected ? "true" : undefined}
                          className={cn(
                            "flex w-full flex-col gap-1 px-4 py-3.5 text-left transition-colors",
                            selected ? "bg-sky-soft/70" : "hover:bg-sunken",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className={cn("font-semibold", reasonMeta?.urgentNotice ? "text-urgent-ink" : "text-ink")}>
                              {reasonMeta?.label ?? report.reason}
                            </span>
                            <span className="shrink-0 text-ink-faint">{statusLabel(report.status)}</span>
                          </div>
                          <p className="truncate text-sm text-ink-soft">
                            {report.targetType === "user" ? "Member" : report.targetType === "post" ? "Post" : "Reply"} ·{" "}
                            {report.targetPreview?.authorHandle ?? "member"}
                          </p>
                          <p className="text-xs tabular-nums text-ink-faint">{formatDateTime(report.createdAt)}</p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>

              {/* Report Detail & Decision Panel */}
              {selectedReport ? (
                <Card variant="flat" className="flex flex-col gap-5">
                  <div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <CardTitle as="h2">
                        {getReportReasonMeta(selectedReport.reason)?.label ?? selectedReport.reason}
                      </CardTitle>
                      <span className="text-xs font-medium text-ink-soft">{statusLabel(selectedReport.status)}</span>
                    </div>
                    <CardDescription className="mt-1 text-xs tabular-nums">
                      Reported by {selectedReport.reporterHandle} on {formatDateTime(selectedReport.createdAt)}
                      {selectedReport.reviewedByHandle && selectedReport.reviewedAt
                        ? ` · Reviewed by ${selectedReport.reviewedByHandle} on ${formatDateTime(selectedReport.reviewedAt)}`
                        : ""}
                    </CardDescription>
                  </div>

                  {getReportReasonMeta(selectedReport.reason)?.urgentNotice ? (
                    <Alert tone="urgent" title="Safety-related report">
                      <p>
                        If a member appears in immediate danger, note that Kalma cannot dispatch emergency responders.{" "}
                        <Link href="/support/urgent">View urgent crisis resources</Link>.
                      </p>
                    </Alert>
                  ) : null}

                  {selectedReport.description ? (
                    <div className="rounded-control bg-sunken p-3.5 text-sm">
                      <p className="text-xs font-semibold text-ink-soft">Reporter note</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-ink">{selectedReport.description}</p>
                    </div>
                  ) : null}

                  {/* Target Preview */}
                  <div className="rounded-card border border-line bg-surface p-4">
                    <p className="text-xs font-semibold text-ink-faint">
                      Reported {selectedReport.targetType}
                      {selectedReport.targetPreview?.authorHandle
                        ? ` · Author: ${selectedReport.targetPreview.authorHandle}`
                        : ""}
                      {selectedReport.targetPreview?.accountStatus
                        ? ` (${selectedReport.targetPreview.accountStatus})`
                        : ""}
                    </p>

                    {!selectedReport.targetPreview ? (
                      <p className="mt-2 text-sm text-ink-faint">Target content is no longer available.</p>
                    ) : selectedReport.targetPreview.kind === "post" ? (
                      <div className="mt-2 flex flex-col gap-2 text-sm">
                        <p className="text-xs text-ink-faint">
                          {getPostTypeMeta(selectedReport.targetPreview.postType)?.label ??
                            selectedReport.targetPreview.postType}{" "}
                          ·{" "}
                          {getTopicMeta(selectedReport.targetPreview.topic)?.label ??
                            selectedReport.targetPreview.topic}{" "}
                          · Status: <span className="font-medium text-ink">{selectedReport.targetPreview.status}</span>
                        </p>
                        {selectedReport.targetPreview.contentWarning ? (
                          <p className="text-xs font-medium text-warning-ink">
                            Content warning: {selectedReport.targetPreview.contentWarning}
                          </p>
                        ) : null}
                        <p className="whitespace-pre-wrap break-words leading-relaxed text-ink">
                          {selectedReport.targetPreview.content}
                        </p>
                      </div>
                    ) : selectedReport.targetPreview.kind === "comment" ? (
                      <div className="mt-2 flex flex-col gap-2 text-sm">
                        <p className="text-xs text-ink-faint">
                          Status: <span className="font-medium text-ink">{selectedReport.targetPreview.status}</span>
                        </p>
                        <p className="whitespace-pre-wrap break-words leading-relaxed text-ink">
                          {selectedReport.targetPreview.content}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-ink">
                        Member handle: <span className="font-semibold">{selectedReport.targetPreview.authorHandle}</span>
                      </p>
                    )}
                  </div>

                  {/* Moderation Action Form */}
                  {availableActions.length === 0 ? (
                    <Alert tone="info" title="Report closed">
                      <p>
                        This report has already been reviewed and closed. Actions remain recorded permanently in the Audit history tab.
                      </p>
                    </Alert>
                  ) : (
                    <form onSubmit={handleActionFormSubmit} className="flex flex-col gap-4 border-t border-line pt-4">
                      <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
                        Decision
                        <select
                          value={effectiveAction}
                          onChange={(e) => setSelectedAction(e.target.value as ModerationActionType)}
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
                        hint="Required for the audit log (1–300 characters)."
                        maxLength={MODERATION_REASON_MAX_LENGTH}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="e.g. Violates medical-advice guideline; hidden for community safety"
                        required
                      />

                      <Textarea
                        label="Internal note (optional)"
                        hint="Visible only to moderators and admins. Never enter private health details."
                        rows={3}
                        maxLength={MODERATION_NOTE_MAX_LENGTH}
                        value={internalNote}
                        onChange={(e) => setInternalNote(e.target.value)}
                        placeholder="Optional review context…"
                      />

                      <div className="flex justify-end">
                        <Button type="submit" loading={submittingAction} disabled={!reason.trim()}>
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          Record decision
                        </Button>
                      </div>
                    </form>
                  )}
                </Card>
              ) : null}
            </div>
          )}
        </TabsContent>

        <TabsContent value="circles" className="mt-5">
          {loading ? (
            <div role="status" aria-label="Loading escalated circle reports" className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
              <Card variant="flat">
                <SkeletonText lines={5} />
              </Card>
              <Card variant="flat">
                <Skeleton className="h-6 w-48" />
                <SkeletonText lines={6} className="mt-4" />
              </Card>
            </div>
          ) : error ? (
            <Alert tone="error" title="Could not load escalated circle reports">
              <p>{error}</p>
              <div className="mt-3">
                <Button size="sm" variant="secondary" onClick={() => loadModerationData()}>
                  Try again
                </Button>
              </div>
            </Alert>
          ) : circleReports.length === 0 ? (
            <EmptyState
              tone="sky"
              icon={<ShieldCheck />}
              title="No escalated Support Circle reports"
              description="Severe safety reports or circle escalations appear here for global review while keeping uninvolved circle content private."
            />
          ) : (
            <div className="grid gap-5 lg:grid-cols-[20.5rem_minmax(0,1fr)] lg:items-start">
              <Card variant="flat" padding="none" className="overflow-hidden">
                <ul className="divide-y divide-line" aria-label="Escalated circle reports">
                  {circleReports.map((cr) => {
                    const selected = cr.id === selectedCircleReport?.id;
                    const reasonMeta = getReportReasonMeta(cr.reason);
                    return (
                      <li key={cr.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectCircleReport(cr.id)}
                          aria-current={selected ? "true" : undefined}
                          className={cn(
                            "flex w-full flex-col gap-1 px-4 py-3.5 text-left transition-colors",
                            selected ? "bg-sky-soft/70" : "hover:bg-sunken",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-urgent-ink">
                              {reasonMeta?.label ?? cr.reason}
                            </span>
                            <span className="shrink-0 text-ink-faint">{statusLabel(cr.status)}</span>
                          </div>
                          <p className="truncate text-sm text-ink-soft">
                            {cr.circleName} · {cr.targetType.replace("_", " ")}
                          </p>
                          <p className="text-xs tabular-nums text-ink-faint">{formatDateTime(cr.createdAt)}</p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>

              {selectedCircleReport ? (
                <Card variant="flat" className="flex flex-col gap-5">
                  <div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <CardTitle as="h2">{selectedCircleReport.circleName}</CardTitle>
                      <span className="text-xs font-medium text-ink-soft">
                        {statusLabel(selectedCircleReport.status)}
                      </span>
                    </div>
                    <CardDescription className="mt-1 text-xs tabular-nums">
                      Reported by {selectedCircleReport.reporterHandle} on{" "}
                      {formatDateTime(selectedCircleReport.createdAt)}
                      {selectedCircleReport.reviewedByHandle && selectedCircleReport.reviewedAt
                        ? ` · Reviewed by ${selectedCircleReport.reviewedByHandle}`
                        : ""}
                    </CardDescription>
                  </div>

                  {selectedCircleReport.description ? (
                    <div className="rounded-control bg-sunken p-3.5 text-sm">
                      <p className="text-xs font-semibold text-ink-soft">Reporter note</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-ink">
                        {selectedCircleReport.description}
                      </p>
                    </div>
                  ) : null}

                  <div className="rounded-card border border-line bg-surface p-4 text-sm">
                    <p className="text-xs font-semibold text-ink-faint">
                      Escalated {selectedCircleReport.targetType.replace("_", " ")}
                      {selectedCircleReport.targetPreview?.authorHandle
                        ? ` · Author: ${selectedCircleReport.targetPreview.authorHandle}`
                        : ""}
                    </p>
                    {selectedCircleReport.targetPreview?.content ? (
                      <p className="mt-2 whitespace-pre-wrap break-words text-ink">
                        {selectedCircleReport.targetPreview.content}
                      </p>
                    ) : null}
                  </div>

                  {availableCircleActions.length === 0 ? (
                    <Alert tone="info" title="Escalated report closed">
                      <p>
                        This escalated circle report has already been reviewed and closed. Actions remain recorded permanently in the Audit history tab.
                      </p>
                    </Alert>
                  ) : (
                    <form onSubmit={handleCircleActionFormSubmit} className="flex flex-col gap-4 border-t border-line pt-4">
                      <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
                        Decision
                        <select
                          value={effectiveCircleAction}
                          onChange={(e) => setSelectedCircleAction(e.target.value as GlobalCircleActionType)}
                          className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
                        >
                          {availableCircleActions.map((a) => (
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
                        placeholder="Audit reason for escalated circle action…"
                        required
                      />
                      <Textarea
                        label="Internal note (optional)"
                        rows={2}
                        maxLength={MODERATION_NOTE_MAX_LENGTH}
                        value={internalNote}
                        onChange={(e) => setInternalNote(e.target.value)}
                        placeholder="Optional note…"
                      />
                      <div className="flex justify-end">
                        <Button type="submit" loading={submittingAction} disabled={!reason.trim()}>
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          Record circle decision
                        </Button>
                      </div>
                    </form>
                  )}
                </Card>
              ) : null}
            </div>
          )}
        </TabsContent>

        <TabsContent value="audit" className="mt-5">
          {loading ? (
            <Card variant="flat" role="status" aria-label="Loading moderation audit history">
              <SkeletonText lines={6} />
            </Card>
          ) : error ? (
            <Alert tone="error" title="Could not load audit history">
              <p>{error}</p>
              <div className="mt-3">
                <Button size="sm" variant="secondary" onClick={() => loadModerationData()}>
                  Try again
                </Button>
              </div>
            </Alert>
          ) : actions.length === 0 ? (
            <EmptyState
              tone="sky"
              icon={<ClipboardList />}
              title="No moderation actions recorded yet"
              description="Every moderation decision is recorded permanently here with timestamp, moderator handle, and reason."
            />
          ) : (
            <Card variant="flat" padding="none" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-sunken text-xs font-semibold text-ink-soft">
                      <th className="px-4 py-3">When</th>
                      <th className="px-4 py-3">Moderator</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Target</th>
                      <th className="px-4 py-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {actions.map((item) => (
                      <tr key={item.id} className="align-top">
                        <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-ink-faint">
                          {formatDateTime(item.createdAt)}
                        </td>
                        <td className="px-4 py-3 font-medium text-ink">{item.moderatorHandle}</td>
                        <td className="px-4 py-3 text-ink">{actionLabel(item.actionType)}</td>
                        <td className="px-4 py-3 text-ink-soft">
                          {item.targetType}
                          {item.targetHandle ? ` · ${item.targetHandle}` : ""}
                        </td>
                        <td className="px-4 py-3 text-ink">
                          <p>{item.reason}</p>
                          {item.internalNote ? (
                            <p className="mt-1 text-xs text-ink-faint">Note: {item.internalNote}</p>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <ConfirmActionDialog
        open={confirmHighImpact}
        title={
          effectiveAction === "suspend_account"
            ? "Temporarily suspend this account?"
            : "Remove this content permanently?"
        }
        description={
          effectiveAction === "suspend_account"
            ? "The member will lose access to Community and protected member areas until restored, and this action is permanently logged."
            : "Removed content is hidden from Community and marked removed in the audit log."
        }
        confirmLabel={effectiveAction === "suspend_account" ? "Suspend account" : "Remove content"}
        confirmTone="urgent"
        loading={submittingAction}
        onConfirm={() => void executeAction()}
        onClose={() => setConfirmHighImpact(false)}
      />

      <ConfirmActionDialog
        open={confirmCircleHighImpact}
        title={
          effectiveCircleAction === "archive_circle"
            ? "Archive this Support Circle?"
            : "Remove this Support Circle content?"
        }
        description={
          effectiveCircleAction === "archive_circle"
            ? "Archiving immediately makes the circle read-only for all members and records this decision in both circle and global audit logs."
            : "Removed content is permanently hidden inside the Support Circle and logged in the audit trail."
        }
        confirmLabel={effectiveCircleAction === "archive_circle" ? "Archive circle" : "Remove content"}
        confirmTone="urgent"
        loading={submittingAction}
        onConfirm={() => void executeCircleAction()}
        onClose={() => setConfirmCircleHighImpact(false)}
      />
    </div>
  );
}
