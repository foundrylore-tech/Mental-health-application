"use client";

import { AlertTriangle, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  REPORT_DESCRIPTION_MAX_LENGTH,
  REPORT_REASONS,
  type ReportReason,
} from "@/lib/community/constants";
import type { CircleReportTargetType } from "@/lib/support-circles/constants";

export type CircleReportTarget = {
  targetType: CircleReportTargetType;
  targetId?: string;
  handle?: string;
  label: string;
};

export function CircleReportDialog({
  circleId,
  target,
  onClose,
}: {
  circleId: string;
  target: CircleReportTarget | null;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [reason, setReason] = useState<ReportReason>("harassment");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedUrgent, setSubmittedUrgent] = useState(false);

  const selectedMeta = REPORT_REASONS.find((r) => r.value === reason);

  function handleOpenChange(open: boolean) {
    if (!open) {
      setError(null);
      setDescription("");
      setSubmittedUrgent(false);
      onClose();
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!target || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circleId)}/reports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: target.targetType,
          targetId: target.targetId,
          handle: target.handle,
          reason,
          description: description.trim() ? description.trim() : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        urgentNotice?: boolean;
        error?: string;
      };

      if (!res.ok) {
        setError(data.error || "Unable to submit report right now.");
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      if (data.urgentNotice) {
        setSubmittedUrgent(true);
      } else {
        toast({
          tone: "success",
          title: "Report submitted anonymously",
          description: "Your identity is kept private from circle members and moderators.",
        });
        handleOpenChange(false);
      }
    } catch {
      setError("Network error while submitting report. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={handleOpenChange}>
      <DialogContent
        title={submittedUrgent ? "Report received — safety resources" : `Report ${target?.label ?? "item"}`}
        description={
          submittedUrgent
            ? "Severe safety reports are escalated to Kalma moderators, and immediate help is always available below."
            : "Your identity is hidden from other circle members and circle moderators."
        }
      >
        {submittedUrgent ? (
          <div className="flex flex-col gap-4">
            <Alert tone="urgent" icon={<ShieldAlert />} title="Immediate support if anyone is in danger">
              <p>
                Kalma moderators are not monitored 24/7 and cannot dispatch emergency care. Please contact{" "}
                <strong>911</strong> or the NCMH Crisis Hotline at <strong>1553</strong> for immediate assistance.
              </p>
            </Alert>
            <div className="flex flex-wrap justify-end gap-2">
              <Link
                href="/support/urgent"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-urgent/35 bg-urgent-soft px-4 text-sm font-medium text-urgent-ink"
              >
                <AlertTriangle className="size-4" aria-hidden="true" />
                Urgent help resources
              </Link>
              <Button onClick={() => handleOpenChange(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {error ? <Alert tone="error">{error}</Alert> : null}

            <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
              Reason
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as ReportReason)}
                className="h-11 rounded-control border border-line-strong/70 bg-surface px-3 text-sm font-normal text-ink"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            {selectedMeta?.urgentNotice ? (
              <Alert tone="urgent" title="Severe safety escalation">
                <p>
                  This reason automatically notifies Kalma safety moderators as well as flagging the item. If someone is in immediate danger,{" "}
                  <Link href="/support/urgent" className="underline underline-offset-2">
                    visit Urgent Help
                  </Link>{" "}
                  right away.
                </p>
              </Alert>
            ) : null}

            <Textarea
              label="Context (optional)"
              hint="Share up to 500 characters to help reviewers understand the concern."
              rows={3}
              maxLength={REPORT_DESCRIPTION_MAX_LENGTH}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional details…"
            />

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => handleOpenChange(false)} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" variant="urgent" loading={submitting}>
                Submit report
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
