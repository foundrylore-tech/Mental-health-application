"use client";

import { Heart } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { setActivityFavorite } from "@/lib/relax/favorites-client";

export function FavoriteToggleButton({
  activityId,
  activityTitle,
  isFavorite,
  onToggle,
  className,
}: {
  activityId: string;
  activityTitle: string;
  isFavorite: boolean;
  onToggle: (activityId: string, nextFavorite: boolean) => void;
  className?: string;
}) {
  const { toast } = useToast();
  const [pending, setPending] = useState(false);

  async function handleClick() {
    if (pending) return;
    const nextState = !isFavorite;
    setPending(true);
    onToggle(activityId, nextState);

    const res = await setActivityFavorite(activityId, nextState);
    setPending(false);

    if (!res.ok) {
      onToggle(activityId, isFavorite);
      toast({
        tone: "error",
        title: "Could not update favorite",
        description: res.error,
      });
      return;
    }

    toast({
      tone: nextState ? "success" : "info",
      title: nextState ? `Saved "${activityTitle}"` : `Removed "${activityTitle}" from favorites`,
    });
  }

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      aria-pressed={isFavorite}
      aria-label={isFavorite ? `Remove ${activityTitle} from favorites` : `Save ${activityTitle} to favorites`}
      disabled={pending}
      className={cn(
        "inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-control border px-2.5 text-xs font-medium whitespace-nowrap transition-colors",
        "disabled:pointer-events-none disabled:opacity-55",
        isFavorite
          ? "border-apricot/45 bg-apricot-soft text-apricot-ink"
          : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
        className,
      )}
    >
      <Heart className={cn("size-4 shrink-0", isFavorite && "fill-current")} aria-hidden="true" />
      <span>{isFavorite ? "Saved" : "Save"}</span>
    </button>
  );
}
