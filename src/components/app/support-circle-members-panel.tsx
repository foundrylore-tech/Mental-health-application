"use client";

import { Check, Flag, MailPlus, Shield, UserMinus, UserX, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { CircleMemberRole } from "@/lib/support-circles/constants";
import type {
  CircleInvitationManagerDTO,
  CircleMemberDTO,
  CirclePendingRequestDTO,
  SupportCircleDetailDTO,
} from "@/lib/support-circles/server";
import { ConfirmActionDialog } from "./community-dialogs";
import type { CircleReportTarget } from "./support-circle-dialogs";

function formatDate(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

export function SupportCircleMembersPanel({
  circle,
  members,
  pendingRequests,
  pendingInvitations,
  onReload,
  onRequestReport,
}: {
  circle: SupportCircleDetailDTO;
  members: CircleMemberDTO[];
  pendingRequests: CirclePendingRequestDTO[];
  pendingInvitations: CircleInvitationManagerDTO[];
  onReload: () => Promise<void>;
  onRequestReport: (target: CircleReportTarget) => void;
}) {
  const { toast } = useToast();
  const isOwner = circle.viewerRole === "owner";
  const isManager = circle.viewerRole === "owner" || circle.viewerRole === "moderator";
  const isArchived = Boolean(circle.archivedAt);

  const [inviteHandle, setInviteHandle] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pendingMemberAction, setPendingMemberAction] = useState<{
    targetHandle: string;
    action: "remove" | "ban" | "promote_moderator" | "demote_moderator";
  } | null>(null);

  async function handleSendInvite(event: FormEvent) {
    event.preventDefault();
    if (!inviteHandle.trim() || inviting) return;
    setInviting(true);
    setInviteError(null);

    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: inviteHandle.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setInviteError(data.error || "Unable to send invitation.");
        setInviting(false);
        return;
      }

      setInviteHandle("");
      setInviting(false);
      toast({ tone: "success", title: "Invitation sent", description: "Delivered privately in Kalma." });
      await onReload();
    } catch {
      setInviteError("Network error while sending invitation.");
      setInviting(false);
    }
  }

  async function handleRevokeInvite(invitationId: string) {
    if (busyKey) return;
    setBusyKey(invitationId);
    try {
      const res = await fetch(
        `/api/support-circles/${encodeURIComponent(circle.id)}/invitations?invitationId=${encodeURIComponent(invitationId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        toast({ tone: "error", title: "Could not revoke invitation" });
      } else {
        toast({ tone: "info", title: "Invitation revoked" });
        await onReload();
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleReviewRequest(membershipId: string, decision: "approve" | "decline") {
    if (busyKey) return;
    setBusyKey(membershipId);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}/membership`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ membershipId, decision }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not update request", description: data.error });
      } else {
        toast({
          tone: decision === "approve" ? "success" : "info",
          title: decision === "approve" ? "Member approved" : "Request declined",
        });
        await onReload();
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleManageMember(
    targetHandle: string,
    action: "remove" | "ban" | "promote_moderator" | "demote_moderator",
  ) {
    if (busyKey) return;
    setBusyKey(`${targetHandle}:${action}`);
    try {
      const res = await fetch(`/api/support-circles/${encodeURIComponent(circle.id)}/membership`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetHandle, action }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ tone: "error", title: "Could not update member", description: data.error });
      } else {
        setPendingMemberAction(null);
        toast({ tone: "success", title: "Membership updated" });
        await onReload();
      }
    } finally {
      setBusyKey(null);
    }
  }

  function roleBadgeText(role: CircleMemberRole) {
    if (role === "owner") return "Owner";
    if (role === "moderator") return "Moderator";
    return "Member";
  }

  return (
    <div className="flex flex-col gap-5">
      {isManager && !isArchived ? (
        <Card as="section" variant="flat" aria-labelledby="invite-heading">
          <CardTitle as="h2" id="invite-heading" className="text-lg">
            Invite a peer by handle
          </CardTitle>
          <CardDescription className="mt-1">
            Capacity is {circle.memberCount} / {circle.memberLimit} active members. Invitations expire in 7 days and use pseudonymous handles only.
          </CardDescription>
          <form onSubmit={handleSendInvite} className="mt-4 flex flex-col gap-3">
            {inviteError ? <Alert tone="error">{inviteError}</Alert> : null}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Input
                  label="Member handle"
                  value={inviteHandle}
                  onChange={(e) => setInviteHandle(e.target.value)}
                  placeholder="Enter handle (e.g. warm_cedar)"
                  disabled={circle.isFull}
                />
              </div>
              <Button type="submit" loading={inviting} disabled={circle.isFull || !inviteHandle.trim()}>
                <MailPlus className="size-4" aria-hidden="true" />
                {circle.isFull ? "Circle full" : "Send invite"}
              </Button>
            </div>
          </form>

          {pendingInvitations.length > 0 ? (
            <div className="mt-5 border-t border-line pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Pending invitations</p>
              <ul className="mt-2 divide-y divide-line">
                {pendingInvitations.map((inv) => (
                  <li key={inv.invitationId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div>
                      <span className="font-medium text-ink">{inv.inviteeHandle}</span>
                      <span className="ml-2 text-xs text-ink-faint">Expires {formatDate(inv.expiresAt)}</span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busyKey === inv.invitationId}
                      onClick={() => void handleRevokeInvite(inv.invitationId)}
                    >
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      ) : null}

      {isManager && pendingRequests.length > 0 ? (
        <Card as="section" variant="tinted" tone="lavender" aria-labelledby="requests-heading">
          <CardTitle as="h2" id="requests-heading" className="text-lg">
            Pending join requests ({pendingRequests.length})
          </CardTitle>
          {circle.isFull ? (
            <Alert tone="warning" className="mt-3">
              This circle is currently at its {circle.memberLimit}-member capacity. Approving new members is disabled while full.
            </Alert>
          ) : null}
          <ul className="mt-3 divide-y divide-lavender/20">
            {pendingRequests.map((req) => (
              <li key={req.membershipId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex items-center gap-2.5">
                  <Avatar name={req.handle} tone="lavender" size="sm" decorative />
                  <div>
                    <p className="text-sm font-semibold text-ink">{req.handle}</p>
                    <p className="text-xs text-ink-faint">Requested {formatDate(req.requestedAt)}</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyKey === req.membershipId}
                    onClick={() => void handleReviewRequest(req.membershipId, "decline")}
                  >
                    <X className="size-4" aria-hidden="true" />
                    Decline
                  </Button>
                  <Button
                    size="sm"
                    disabled={circle.isFull || busyKey === req.membershipId}
                    onClick={() => void handleReviewRequest(req.membershipId, "approve")}
                  >
                    <Check className="size-4" aria-hidden="true" />
                    Approve
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card as="section" variant="flat" aria-labelledby="members-heading">
        <CardTitle as="h2" id="members-heading" className="text-lg">
          Members ({members.length} / {circle.memberLimit})
        </CardTitle>
        <CardDescription className="mt-1">
          Only pseudonymous handles and circle roles are shown here.
        </CardDescription>

        <ul className="mt-4 divide-y divide-line">
          {members.map((member) => {
            const canRemoveTarget =
              isManager &&
              !isArchived &&
              !member.isSelf &&
              member.role !== "owner" &&
              (isOwner || member.role === "member");
            const canToggleMod = isOwner && !isArchived && !member.isSelf && member.role !== "owner";

            return (
              <li key={member.handle} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={member.handle} tone={member.role === "owner" ? "lavender" : "sky"} size="sm" decorative />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {member.handle}
                      {member.isSelf ? <span className="ml-1.5 text-xs font-normal text-ink-faint">(you)</span> : null}
                    </p>
                    <p className="text-xs text-ink-faint">
                      <span className={member.role !== "member" ? "font-medium text-lavender-ink" : ""}>
                        {roleBadgeText(member.role)}
                      </span>
                      {member.joinedAt ? ` · Joined ${formatDate(member.joinedAt)}` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {canToggleMod ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={Boolean(busyKey)}
                      onClick={() =>
                        setPendingMemberAction({
                          targetHandle: member.handle,
                          action: member.role === "moderator" ? "demote_moderator" : "promote_moderator",
                        })
                      }
                    >
                      <Shield className="size-4" aria-hidden="true" />
                      {member.role === "moderator" ? "Remove mod" : "Make mod"}
                    </Button>
                  ) : null}

                  {canRemoveTarget ? (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          setPendingMemberAction({
                            targetHandle: member.handle,
                            action: "remove",
                          })
                        }
                      >
                        <UserMinus className="size-4" aria-hidden="true" />
                        Remove
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          setPendingMemberAction({
                            targetHandle: member.handle,
                            action: "ban",
                          })
                        }
                      >
                        <UserX className="size-4 text-urgent" aria-hidden="true" />
                        Ban
                      </Button>
                    </>
                  ) : null}

                  {!member.isSelf ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Report ${member.handle}`}
                      onClick={() =>
                        onRequestReport({
                          targetType: "circle_member",
                          handle: member.handle,
                          label: `member ${member.handle}`,
                        })
                      }
                    >
                      <Flag className="size-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <ConfirmActionDialog
        open={Boolean(pendingMemberAction)}
        title={
          pendingMemberAction?.action === "ban"
            ? `Ban ${pendingMemberAction.targetHandle} from this circle?`
            : pendingMemberAction?.action === "remove"
              ? `Remove ${pendingMemberAction.targetHandle} from this circle?`
              : pendingMemberAction?.action === "promote_moderator"
                ? `Make ${pendingMemberAction.targetHandle} a circle moderator?`
                : pendingMemberAction?.action === "demote_moderator"
                  ? `Remove moderator role from ${pendingMemberAction.targetHandle}?`
                  : ""
        }
        description={
          pendingMemberAction?.action === "ban"
            ? "They will be removed immediately and prevented from rejoining or accepting invitations to this circle."
            : pendingMemberAction?.action === "remove"
              ? "They will lose access to this circle unless invited or approved again later."
              : pendingMemberAction?.action === "promote_moderator"
                ? "Circle moderators can review circle reports, hide or remove circle posts, and manage standard members."
                : "They will return to standard member permissions inside this circle."
        }
        confirmLabel={
          pendingMemberAction?.action === "ban"
            ? "Ban member"
            : pendingMemberAction?.action === "remove"
              ? "Remove member"
              : pendingMemberAction?.action === "promote_moderator"
                ? "Make moderator"
                : "Remove role"
        }
        confirmTone={pendingMemberAction?.action === "ban" || pendingMemberAction?.action === "remove" ? "urgent" : "primary"}
        loading={Boolean(busyKey)}
        onConfirm={() =>
          pendingMemberAction
            ? void handleManageMember(pendingMemberAction.targetHandle, pendingMemberAction.action)
            : undefined
        }
        onClose={() => setPendingMemberAction(null)}
      />
    </div>
  );
}
