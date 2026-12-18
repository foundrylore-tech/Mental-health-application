"use client";

import { Download, ShieldAlert, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useNavigationGuard } from "@/components/layout/navigation-guard";
import { ACCOUNT_DELETE_PHRASE } from "@/lib/account/privacy-tools";

export function AccountPrivacyControls({
  handle,
  email,
}: {
  handle: string;
  email: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { clearPrivateStateOnSignOut } = useNavigationGuard();

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [acknowledge, setAcknowledge] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDownloadExport() {
    if (exporting) return;
    setExporting(true);
    setExportError(null);

    try {
      const response = await fetch("/api/account/export", {
        method: "GET",
        cache: "no-store",
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Unable to export your data right now.");
      }

      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") || "";
      const filenameMatch = disposition.match(/filename="([^"]+)"/);
      const filename = filenameMatch?.[1] || `kalma-personal-data-${new Date().toISOString().slice(0, 10)}.json`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      toast({ tone: "success", title: "Personal data downloaded" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to export your data right now.";
      setExportError(message);
      toast({ tone: "error", title: message });
    } finally {
      setExporting(false);
    }
  }

  function resetDeleteModal() {
    setPassword("");
    setConfirmPhrase("");
    setAcknowledge(false);
    setDeleteError(null);
  }

  async function handleDeleteAccount(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);

    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          password,
          confirmPhrase: confirmPhrase.trim(),
          acknowledgeIrreversible: acknowledge,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Unable to delete your account right now.");
      }

      clearPrivateStateOnSignOut();
      setDeleteOpen(false);
      resetDeleteModal();
      toast({ tone: "success", title: "Your account has been permanently deleted." });
      router.replace("/sign-in?deleted=1");
      router.refresh();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Unable to delete your account right now.");
    } finally {
      setDeleting(false);
    }
  }

  const canSubmitDelete =
    password.length > 0 && confirmPhrase.trim() === ACCOUNT_DELETE_PHRASE && acknowledge && !deleting;

  return (
    <Card as="section" aria-labelledby="privacy-data-heading">
      <CardTitle as="h2" id="privacy-data-heading">
        Your privacy &amp; data
      </CardTitle>
      <CardDescription className="mt-1">
        Signed in as <span className="font-medium text-ink">@{handle}</span>
        {email ? ` (${email})` : ""}. Under the Philippine Data Privacy Act (RA 10173), you can export a copy of your
        personal records or permanently delete your account.
      </CardDescription>

      {exportError ? (
        <Alert tone="error" className="mt-4">
          {exportError}
        </Alert>
      ) : null}

      <div className="mt-5 grid gap-4">
        <div className="rounded-control border border-line bg-canvas p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-ink">Download personal data (.json)</h3>
              <p className="mt-1 text-sm text-ink-soft">
                Includes your profile, consents, mood check-ins, server-decrypted journal entries, activity favorites,
                daily challenge completions, and your own community and circle activity without other members&apos; IDs.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              loading={exporting}
              onClick={() => void handleDownloadExport()}
              className="shrink-0"
            >
              <Download className="size-4" aria-hidden="true" />
              Download my data
            </Button>
          </div>
        </div>

        <div className="rounded-control border border-urgent/25 bg-urgent-soft/50 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-urgent-ink">Delete my account</h3>
              <p className="mt-1 text-sm text-urgent-ink/90">
                Permanently deletes your login, profile, private mood history, encrypted journal entries, favorites,
                and posts. Support Circles you own transfer to a circle moderator or oldest active member (or archive if
                empty), while anonymized safety audit records omit your account ID.
              </p>
              <p className="mt-1.5 text-xs text-urgent-ink/80">
                If you are exporting your journal or mood history for your records, download it before deleting. Need
                password recovery first? Use{" "}
                <Link href="/forgot-password" className="font-medium underline underline-offset-2">
                  Forgot password
                </Link>
                .
              </p>
            </div>

            <Dialog
              open={deleteOpen}
              onOpenChange={(open) => {
                setDeleteOpen(open);
                if (!open) resetDeleteModal();
              }}
            >
              <DialogTrigger asChild>
                <Button type="button" variant="urgent" className="shrink-0">
                  <Trash2 className="size-4" aria-hidden="true" />
                  Delete account
                </Button>
              </DialogTrigger>
              <DialogContent
                title="Delete your Kalma account permanently"
                description="This action cannot be undone. All private mood entries, decrypted journal data, and personal profile records will be permanently removed."
              >
                <form onSubmit={(e) => void handleDeleteAccount(e)} className="flex flex-col gap-4">
                  <Alert tone="urgent" title="Before you continue">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <p>
                        You will be signed out immediately and cannot recover journal entries or mood history once
                        deleted.
                      </p>
                    </div>
                  </Alert>

                  {deleteError ? <Alert tone="error">{deleteError}</Alert> : null}

                  <Input
                    label="Current password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />

                  <Input
                    label={`Type ${ACCOUNT_DELETE_PHRASE} to confirm`}
                    value={confirmPhrase}
                    onChange={(e) => setConfirmPhrase(e.target.value)}
                    placeholder={ACCOUNT_DELETE_PHRASE}
                    autoCapitalize="characters"
                    spellCheck={false}
                    required
                  />

                  <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-sm text-ink-soft">
                    <input
                      type="checkbox"
                      checked={acknowledge}
                      onChange={(e) => setAcknowledge(e.target.checked)}
                      className="mt-1 size-4 shrink-0 accent-primary"
                    />
                    <span>I understand this permanently deletes my Kalma account and private records.</span>
                  </label>

                  <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={deleting}
                      onClick={() => setDeleteOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" variant="urgent" loading={deleting} disabled={!canSubmitDelete}>
                      Permanently delete account
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>
    </Card>
  );
}
