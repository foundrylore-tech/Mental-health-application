"use client";

import { CheckCircle2, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export type AccountWarningDTO = {
  id: string;
  targetType: string;
  policyReason: string;
  createdAt: string;
  acknowledgedAt: string | null;
};

export function AccountWarningsBanner({ className }: { className?: string }) {
  const { toast } = useToast();
  const [warnings, setWarnings] = useState<AccountWarningDTO[]>([]);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/account/warnings")
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => ({}))) as { warnings?: AccountWarningDTO[] };
        if (active && Array.isArray(data.warnings)) {
          setWarnings(data.warnings.filter((w) => !w.acknowledgedAt));
        }
      })
      .catch(() => {
        // Non-blocking notice banner
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleAcknowledge(warningId: string) {
    if (acknowledgingId) return;
    setAcknowledgingId(warningId);
    try {
      const res = await fetch("/api/account/warnings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ warningId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        toast({ tone: "error", title: "Could not acknowledge notice", description: data.error });
        setAcknowledgingId(null);
        return;
      }

      setWarnings((prev) => prev.filter((w) => w.id !== warningId));
      setAcknowledgingId(null);
      toast({ tone: "info", title: "Community guidelines notice acknowledged" });
    } catch {
      toast({ tone: "error", title: "Could not acknowledge notice", description: "Please try again." });
      setAcknowledgingId(null);
    }
  }

  if (warnings.length === 0) return null;

  return (
    <div className={className} aria-label="Community guidelines notices">
      <div className="flex flex-col gap-3">
        {warnings.map((warning) => (
          <Alert
            key={warning.id}
            tone="warning"
            icon={<ShieldAlert />}
            title="Community guidelines reminder"
          >
            <p>{warning.policyReason}</p>
            <p className="mt-1 text-xs opacity-85">
              Issued{" "}
              <time dateTime={warning.createdAt} className="tabular-nums">
                {new Date(warning.createdAt).toLocaleDateString("en-PH", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </time>{" "}
              ·{" "}
              <Link href="/legal/community-guidelines">Review Community Guidelines</Link>
            </p>
            <div className="mt-3">
              <Button
                size="sm"
                variant="secondary"
                loading={acknowledgingId === warning.id}
                onClick={() => void handleAcknowledge(warning.id)}
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                I understand and acknowledge
              </Button>
            </div>
          </Alert>
        ))}
      </div>
    </div>
  );
}
