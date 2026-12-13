"use client";

import { Ban, Flag, LifeBuoy, Phone, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { SkeletonText } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  getReportReasonMeta,
  REPORT_DESCRIPTION_MAX_LENGTH,
  REPORT_REASONS,
  type ReportReason,
} from "@/lib/community/constants";
import { cn } from "@/lib/cn";

export type ReportTarget =
  | { type: "post"; id: string; authorHandle: string }
  | { type: "comment"; id: string; authorHandle: string }
  | { type: "user"; handle: string };

export type BlockedMember = {
  id: string;
  handle: string;
  createdAt: string;
};

export function ReportDialog({
  target,
  onClose,
}: {
  target: ReportTarget | null;
  onClose: () => void;
}) {
  const targetKey = target
    ? target.type === "user"
      ? `user:${target.handle}`
      : `${target.type}:${target.id}`
    : "closed";

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      {target ? <ReportDialogBody key={targetKey} target={target} onClose={onClose} /> : null}
    </Dialog>
  );
}

function ReportDialogBody({
  target,
  onClose,
}: {
  target: ReportTarget;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [reason, setReason] = useState<ReportReason>("harassment");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedUrgent, setSubmittedUrgent] = useState<boolean | null>(null);

  const reasonMeta = getReportReasonMeta(reason);
  const showUrgentHelp = Boolean(reasonMeta?.urgentNotice) || submittedUrgent === true;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const payload =
        target.type === "user"
          ? { targetType: "user", handle: target.handle, reason, description: description.trim() || undefined }
          : { targetType: target.type, targetId: target.id, reason, description: description.trim() || undefined };

      const res = await fetch("/api/community/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string; urgentNotice?: boolean };
      if (!res.ok) {
        setError(data.error || "Unable to submit this report right now.");
        setSubmitting(false);
        return;
      }

      setSubmittedUrgent(Boolean(data.urgentNotice));
      setSubmitting(false);
      toast({
        tone: "success",
        title: "Report submitted",
        description: "Thank you for letting our moderation team know.",
      });
    } catch {
      setError("Network error while sending report. Please try again.");
      setSubmitting(false);
    }
  }

  const targetSummary =
    target.type === "post"
      ? `Post by ${target.authorHandle}`
      : target.type === "comment"
        ? `Reply by ${target.authorHandle}`
        : `Member ${target.handle}`;

  return (
    <DialogContent
        title={submittedUrgent !== null ? "Report received" : "Report to moderators"}
        description={
          submittedUrgent !== null
            ? "A moderator will review this report against Kalma's Community Guidelines."
            : `${targetSummary}. Reports are confidential—your handle is not shown to the person you report.`
        }
        className="max-w-lg"
      >
        {submittedUrgent !== null ? (
          <div className="flex flex-col gap-4">
            <Alert tone={submittedUrgent ? "urgent" : "info"} title="Moderation is not emergency response">
              <p>
                Reports go into our moderation review queue and are not monitored 24/7. If someone is in immediate danger or needs crisis support right now, please reach out directly.
              </p>
            </Alert>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/support/urgent"
                onClick={onClose}
                className="inline-flex min-h-11 items-center gap-2 rounded-control bg-urgent px-4 text-sm font-medium text-on-urgent"
              >
                <LifeBuoy className="size-4" aria-hidden="true" />
                Open urgent help
              </Link>
              <a
                href="tel:1553"
                className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line-strong/60 bg-surface px-4 text-sm font-medium text-ink hover:bg-sunken"
              >
                <Phone className="size-4" aria-hidden="true" />
                Call NCMH 1553
              </a>
              <Button variant="ghost" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {error ? <Alert tone="error">{error}</Alert> : null}

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold text-ink">What would you like moderators to review?</legend>
              <div className="flex flex-col gap-1.5">
                {REPORT_REASONS.map((item) => {
                  const selected = reason === item.value;
                  return (
                    <label
                      key={item.value}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center gap-3 rounded-control border px-3.5 py-2 text-sm transition-colors",
                        selected ? "border-sky bg-sky-soft text-sky-ink font-medium" : "border-line bg-surface text-ink hover:bg-sunken",
                      )}
                    >
                      <input
                        type="radio"
                        name="report-reason"
                        value={item.value}
                        checked={selected}
                        onChange={() => setReason(item.value)}
                        className="size-4 accent-primary"
                      />
                      <span>{item.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {showUrgentHelp ? (
              <Alert tone="urgent" title="For immediate safety concerns">
                <p>
                  Kalma cannot dispatch emergency help. If someone may be in immediate danger, contact{" "}
                  <a href="tel:911">Emergency 911</a> or <a href="tel:1553">NCMH 1553</a>, or view{" "}
                  <Link href="/support/urgent" onClick={onClose}>
                    urgent help resources
                  </Link>
                  .
                </p>
              </Alert>
            ) : null}

            <Textarea
              label="Optional note for moderators"
              hint={`Up to ${REPORT_DESCRIPTION_MAX_LENGTH} characters. Share any brief context that helps review.`}
              rows={3}
              maxLength={REPORT_DESCRIPTION_MAX_LENGTH}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional context (plain text only)…"
            />

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" loading={submitting}>
                <Flag className="size-4" aria-hidden="true" />
                Submit report
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
  );
}

export function ConfirmActionDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmTone = "primary",
  loading = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone?: "primary" | "urgent";
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (!next && !loading ? onClose() : undefined)}>
      <DialogContent title={title} description={description}>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={confirmTone === "urgent" ? "urgent" : "primary"}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function BlocksDialog({
  open,
  onClose,
  onBlocksChanged,
}: {
  open: boolean;
  onClose: () => void;
  onBlocksChanged: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      {open ? <BlocksDialogBody onBlocksChanged={onBlocksChanged} /> : null}
    </Dialog>
  );
}

function BlocksDialogBody({ onBlocksChanged }: { onBlocksChanged: () => void }) {
  const { toast } = useToast();
  const [blocks, setBlocks] = useState<BlockedMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    fetch("/api/community/blocks")
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { blocks?: BlockedMember[]; error?: string };
        if (!res.ok) throw new Error(data.error || "Unable to load blocked members.");
        if (active) {
          setBlocks(data.blocks ?? []);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Unable to load blocked members.");
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleUnblock(block: BlockedMember) {
    setUnblockingId(block.id);
    try {
      const res = await fetch(`/api/community/blocks?id=${encodeURIComponent(block.id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not unblock member", description: data.error });
        setUnblockingId(null);
        return;
      }

      setBlocks((prev) => prev.filter((item) => item.id !== block.id));
      setUnblockingId(null);
      toast({
        tone: "info",
        title: `Unblocked ${block.handle}`,
        description: "Their posts and replies can appear in your feed again.",
      });
      onBlocksChanged();
    } catch {
      toast({ tone: "error", title: "Could not unblock member", description: "Please try again." });
      setUnblockingId(null);
    }
  }

  return (
    <DialogContent
      title="Blocked accounts"
      description="When you block someone, you won't see each other's posts, replies, or reactions in Community. Blocking is private and does not notify them."
    >
        {loading ? (
          <div role="status" aria-label="Loading blocked accounts" className="py-2">
            <SkeletonText lines={3} />
          </div>
        ) : error ? (
          <Alert tone="error">{error}</Alert>
        ) : blocks.length === 0 ? (
          <div className="rounded-card border border-line bg-sunken p-4 text-sm text-ink-soft">
            <p className="flex items-center gap-2 font-medium text-ink">
              <ShieldAlert className="size-4 text-ink-soft" aria-hidden="true" />
              No blocked accounts
            </p>
            <p className="mt-1">You can block any member from the menu on their post or reply at any time.</p>
          </div>
        ) : (
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {blocks.map((block) => (
              <li key={block.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">{block.handle}</p>
                  <p className="text-xs tabular-nums text-ink-faint">
                    Blocked {new Date(block.createdAt).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={unblockingId === block.id}
                  onClick={() => handleUnblock(block)}
                >
                  <Ban className="size-3.5" aria-hidden="true" />
                  Unblock
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
  );
}
